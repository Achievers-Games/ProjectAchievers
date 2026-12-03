import { env } from '../env';
import { countSteamCall } from '../steam-quota';
import { fetchRetry, SyncError } from './errors';

const API = 'https://api.steampowered.com';

export interface OwnedGame {
  appid: number;
  name: string;
  playtime_forever?: number;
  playtime_2weeks?: number;
  rtime_last_played?: number;
  /** Minutes jouées hors ligne, en plus de `playtime_forever` : leurs succès arrivent en bloc. */
  playtime_disconnected?: number;
  has_community_visible_stats?: boolean;
  /** Prêté par un membre de la famille Steam : le temps de jeu reste celui du joueur. */
  family_shared?: boolean;
}

export async function steamGet(path: string, params: Record<string, string | number>) {
  const url = new URL(`${API}${path}`);
  url.searchParams.set('key', env().STEAM_API_KEY ?? '');
  url.searchParams.set('format', 'json');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  countSteamCall(url);
  return fetchRetry(url);
}

const LIBRARY = {
  include_appinfo: 1,
  include_played_free_games: 1,
  // Par défaut, Steam retire de la liste les jeux qu'il n'a pas validés.
  skip_unvetted_apps: 0,
  // Les jeux d'une famille Steam, avec le temps de jeu du joueur lui-même : sans ce paramètre,
  // ils n'étaient retrouvés qu'en lisant la bibliothèque de chaque ami, et sans leur temps.
  include_family_licenses: 1,
};

/**
 * `playtime_forever` ne compte que le temps joué connecté : celui hors ligne arrive à part, dans
 * `playtime_disconnected`. Le profil Steam montre les deux additionnés (Lies of P : 10,7 h au
 * profil, 3 h connecté) ; le site aussi, partout où il lit un temps de jeu.
 */
const withOfflineTime = (game: OwnedGame): OwnedGame =>
  game.playtime_disconnected
    ? { ...game, playtime_forever: (game.playtime_forever ?? 0) + game.playtime_disconnected }
    : game;

async function ownedGames(steamId: string, extra: Record<string, number> = {}) {
  const response = await steamGet('/IPlayerService/GetOwnedGames/v1/', {
    steamid: steamId,
    ...LIBRARY,
    ...extra,
  });
  if (!response.ok) throw new Error(`GetOwnedGames a répondu ${response.status}`);
  const data = (await response.json()) as {
    response?: { games?: OwnedGame[]; game_count?: number };
  };
  // Steam répond 200 avec un objet vide quand les détails de jeu sont privés. Une bibliothèque
  // publique mais vide donne `game_count: 0` sans `games` : ce n'est pas un profil privé.
  if (data.response?.games) return data.response.games.map(withOfflineTime);
  if (typeof data.response?.game_count === 'number') return [];
  throw new SyncError('sync_steam_private');
}

/**
 * Les jeux de la bibliothèque, en un appel : de quoi repérer un jeu acheté sans relire tous les
 * succès. Les jeux sans succès en font partie, pour leur temps de jeu. Les jeux gratuits jamais
 * lancés n'y sont pas.
 */
export async function fetchLibrary(steamId: string) {
  return ownedGames(steamId);
}

/**
 * Ceux de ces jeux que la bibliothèque liste, jeux de la famille compris, avec leur nom et leur
 * temps de jeu : `appids_filter` réduit la réponse à ces jeux (221 octets pour un, contre 95 Ko
 * pour une bibliothèque de 557 jeux).
 */
export async function fetchOwnedApps(steamId: string, appIds: number[]) {
  if (!appIds.length) return [];
  const filter = Object.fromEntries(
    appIds.map((appId, index) => [`appids_filter[${index}]`, appId]),
  );
  const wanted = new Set(appIds);
  return (await ownedGames(steamId, filter)).filter((game) => wanted.has(game.appid));
}

/**
 * Ce que Steam cache encore, d'après la dernière synchronisation : la bibliothèque entière (profil
 * ou détails des jeux privés), ou seulement le temps de jeu.
 */
export type SteamPrivacy = 'library' | 'playtime';

export function steamPrivacy(account: {
  syncError: string | null;
  playtimeHidden: boolean;
}): SteamPrivacy | null {
  if (account.syncError === 'sync_steam_private') return 'library';
  return account.playtimeHidden ? 'playtime' : null;
}

/**
 * Ce que Steam montre en ce moment, en un appel léger, sans le nom des jeux : la bibliothèque, et
 * du temps de jeu. Steam n'expose pas ces réglages seuls : `probe`, des jeux où le joueur a des
 * succès donc du temps, réduit la réponse à eux.
 */
export async function steamVisibility(steamId: string, probe: number[] = []) {
  const response = await steamGet('/IPlayerService/GetOwnedGames/v1/', {
    steamid: steamId,
    include_played_free_games: 1,
    ...Object.fromEntries(probe.map((appId, index) => [`appids_filter[${index}]`, appId])),
  });
  if (!response.ok) throw new Error(`GetOwnedGames a répondu ${response.status}`);
  const data = (await response.json()) as {
    response?: { games?: OwnedGame[]; game_count?: number };
  };
  // Même lecture que la synchronisation : un objet vide, c'est une bibliothèque cachée.
  const games = data.response?.games;
  return {
    library: !!games || typeof data.response?.game_count === 'number',
    playtime: (games ?? []).some((game) => (game.playtime_forever ?? 0) > 0),
  };
}

/**
 * La bibliothèque du joueur. Les jeux gratuits forment une seconde liste, bien plus longue : n'en
 * sont gardés que ceux qu'il a réellement lancés, pour ne pas remplir son profil de jeux jamais vus.
 */
export async function fetchOwnedGames(steamId: string): Promise<OwnedGame[]> {
  const games = await ownedGames(steamId);
  const free = await ownedGames(steamId, { include_free_sub: 1, include_all_free_games: 1 }).catch(
    () => [],
  );
  const listed = new Set(games.map((game) => game.appid));
  return [
    ...games,
    ...free.filter((game) => !listed.has(game.appid) && (game.playtime_forever ?? 0) > 0),
  ];
}

export async function fetchRecentGames(steamId: string): Promise<OwnedGame[]> {
  const response = await steamGet('/IPlayerService/GetRecentlyPlayedGames/v1/', {
    steamid: steamId,
  });
  if (!response.ok) return [];
  const data = (await response.json()) as { response?: { games?: OwnedGame[] } };
  return (data.response?.games ?? []).map(withOfflineTime);
}

/** Au-delà d'aucun jeu connu : la réponse porte alors tous les succès obtenus, donc leur nombre. */
const ALL_ACHIEVEMENTS = 10_000;
/**
 * Moins que le plafond de Steam (300) : la réponse porte chaque succès obtenu, et une grosse
 * bibliothèque pesait alors des dizaines de Mo d'un coup sur le petit NAS.
 */
const TOP_PER_CALL = 100;

/**
 * Un succès obtenu, tel que GetTopAchievementsForGames le décrit. Ni identifiant technique ni
 * date : le couple `statid`/`bit` est sa position dans les statistiques du jeu.
 */
export interface TopAchievement {
  statid?: number;
  bit?: number;
  name?: string;
  desc?: string;
  icon?: string;
  hidden?: boolean;
}

export interface TopGame {
  total: number;
  achievements: TopAchievement[];
}

/**
 * Par jeu, les succès que le joueur a obtenus et le total du jeu, en français comme le catalogue.
 * C'est ce qui dit, sans lire chaque jeu, lesquels ont bougé : une bibliothèque de 700 jeux se
 * vérifie en sept appels au lieu de 700. Mesuré : un succès y apparaît quelques secondes après son
 * déblocage, quand GetPlayerAchievements met de 40 s à 5 min. Les lots partent l'un après l'autre,
 * et `onGame` lit chaque jeu avant que le lot suivant n'arrive.
 */
export async function fetchTopAchievements(
  steamId: string,
  appIds: number[],
  onGame?: (appId: number, game: TopGame) => Promise<void>,
) {
  const counts = new Map<number, { unlocked: number; total: number }>();
  for (let index = 0; index < appIds.length; index += TOP_PER_CALL) {
    const params: Record<string, string | number> = {
      steamid: steamId,
      max_achievements: ALL_ACHIEVEMENTS,
      language: 'french',
    };
    appIds
      .slice(index, index + TOP_PER_CALL)
      .forEach((appId, position) => (params[`appids[${position}]`] = appId));
    const response = await steamGet('/IPlayerService/GetTopAchievementsForGames/v1/', params);
    if (!response.ok) throw new Error(`GetTopAchievementsForGames a répondu ${response.status}`);
    const data = (await response.json()) as {
      response?: {
        games?: { appid: number; total_achievements?: number; achievements?: TopAchievement[] }[];
      };
    };
    for (const game of data.response?.games ?? []) {
      const achievements = game.achievements ?? [];
      const total = game.total_achievements ?? 0;
      counts.set(game.appid, { unlocked: achievements.length, total });
      await onGame?.(game.appid, { total, achievements });
    }
  }
  return counts;
}

/** Les succès obtenus sur un seul jeu ; `null` si Steam ne le décrit pas. */
export async function fetchTopGame(steamId: string, appId: number) {
  let found: TopGame | null = null;
  await fetchTopAchievements(steamId, [appId], async (_, game) => {
    found = game;
  });
  return found as TopGame | null;
}

/** Le nombre de succès obtenus et le total, par jeu. */
export const achievementCounts = (steamId: string, appIds: number[]) =>
  fetchTopAchievements(steamId, appIds);

export async function fetchUnlocks(steamId: string, appId: number) {
  return (await fetchUnlockList(steamId, appId)).unlocks;
}

/**
 * Les succès obtenus, et `cleared` : Steam a bien listé les succès du jeu, aucun n'est obtenu.
 * C'est la trace d'une remise à zéro (`reset_all_stats`), pas d'un raté, qui répond en erreur.
 */
export async function fetchUnlockList(steamId: string, appId: number) {
  const response = await steamGet('/ISteamUserStats/GetPlayerAchievements/v1/', {
    steamid: steamId,
    appid: appId,
  });
  // 400 : le jeu n'a pas de statistiques. Ce n'est pas une erreur du joueur.
  if (response.status === 400) return { unlocks: [], cleared: false };
  if (response.status === 403) {
    throw new SyncError('sync_steam_achievements_private');
  }
  if (!response.ok) throw new Error(`GetPlayerAchievements a répondu ${response.status}`);

  const data = (await response.json()) as {
    playerstats?: {
      success?: boolean;
      achievements?: { apiname: string; achieved: number; unlocktime: number }[];
    };
  };
  if (!data.playerstats || data.playerstats.success === false) {
    throw new Error('GetPlayerAchievements : liste de succès indisponible');
  }
  // Un jeu à statistiques sans aucun succès répond sans liste : rien d'obtenu, rien d'effacé.
  const achievements = data.playerstats.achievements ?? [];
  if (!Array.isArray(achievements)) {
    throw new Error('GetPlayerAchievements : liste de succès illisible');
  }
  const unlocks = achievements
    .filter((a) => a.achieved === 1)
    .map((a) => ({
      platformAchievementId: a.apiname,
      unlockedAt: new Date(Number.isFinite(a.unlocktime) ? a.unlocktime * 1000 : 0),
    }));
  return { unlocks, cleared: achievements.length > 0 && unlocks.length === 0 };
}
