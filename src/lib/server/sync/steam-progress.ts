import type { OwnedGame } from './steam-http';

/**
 * Le jeu n'a pas bougé depuis la dernière synchronisation : ni nouveau lancement, ni temps de jeu
 * en plus. `GetOwnedGames` n'envoie plus `rtime_last_played` : deux dates absentes ne disaient donc
 * rien, et le jeu était sauté à chaque passage — plus aucun succès Steam n'arrivait.
 *
 * Cette règle n'est plus qu'un recours : la synchronisation compare d'abord le nombre de succès
 * que Steam annonce par jeu (`achievementCounts`), ce qui voit aussi un succès publié en retard.
 */
export const unchangedSince = (
  known: { lastPlayedAt: Date | null; playtimeMinutes: number },
  playedAt: Date | null,
  minutes: number,
  recentMinutes = 0,
) =>
  recentMinutes === 0 &&
  (known.lastPlayedAt?.getTime() ?? null) === (playedAt?.getTime() ?? null) &&
  known.playtimeMinutes === minutes;

/**
 * La date de dernier lancement à enregistrer. `GetOwnedGames` ne la donne plus : un temps de jeu
 * qui a grandi depuis la dernière lecture prouve que le joueur y a joué entre-temps, daté à la
 * lecture. `undefined` garde la date connue : un jeu sans signal ne perd jamais la sienne.
 */
export const steamPlayedAt = (
  game: Pick<OwnedGame, 'rtime_last_played' | 'playtime_forever'>,
  knownMinutes?: number,
  now = new Date(),
): Date | undefined => {
  if (game.rtime_last_played) return new Date(game.rtime_last_played * 1000);
  if (knownMinutes !== undefined && (game.playtime_forever ?? 0) > knownMinutes) return now;
  return undefined;
};

/** `GetRecentlyPlayedGames` couvre les deux dernières semaines. */
const RECENT_WINDOW = 14 * 24 * 60 * 60 * 1000;
/** Les rangs départagés à la minute, tous datés dans la fenêtre. */
const RANK_SLOTS = 60;

/**
 * Un jeu de la liste des jeux récents de Steam a été lancé ces deux dernières semaines, sans plus
 * de précision : cette liste est triée par temps de jeu sur la période, pas par date, et ne
 * porte aucune date. Sans date aussi récente en base, il est daté au début de la fenêtre : il
 * entre dans le rail des amis sans jamais passer devant un lancement vraiment daté (jeu en cours,
 * temps de jeu qui grandit). Une minute d'écart par rang garde le plus joué devant.
 * `undefined` : la date connue est déjà dans la fenêtre, elle fait foi.
 */
export const recentlyPlayedAt = (
  known: Date | null,
  rank: number,
  now = Date.now(),
): Date | undefined =>
  known && known.getTime() >= now - RECENT_WINDOW
    ? undefined
    : new Date(
        now - RECENT_WINDOW + (RANK_SLOTS - Math.min(Math.max(rank, 0), RANK_SLOTS - 1)) * 60_000,
      );
