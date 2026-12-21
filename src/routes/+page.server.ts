import {
  barelyPlayedGame,
  cardFeed,
  homePodium,
  homePopularGames,
  dashboard,
  friendsPlaying,
  homeBackdrop,
  homeBanners,
  toBanner,
} from '#lib/server/queries';
import { unlinkedPlatforms } from '#lib/server/accounts';
import { db } from '#lib/server/db';
import { friendUnlocks, loadUnlockDiscussion, unlockThreadFor } from '#lib/server/activity';
import { commentActions } from '#lib/server/comments';
import { homeGuides } from '#lib/server/guides';
import { profitableGames, suggestions } from '#lib/server/recommendations';
import { randomTagline } from '#lib/taglines';
import { logger } from '#lib/logger';
import type { Actions, PageServerLoad } from './$types';

const log = logger('Accueil');

/** Au-delà, l'accueil connecté écrit au journal la durée de chaque lecture (mesure du 21/12). */
const SLOW_HOME = 400;

/** Chronomètre chaque lecture de l'accueil : le journal dit laquelle retient la page. */
function stopwatch() {
  const started = performance.now();
  const parts: Record<string, number> = {};
  const time = <T>(name: string, task: Promise<T>) =>
    task.finally(() => {
      parts[name] = Math.round(performance.now() - started);
    });
  const report = (label: string) => {
    const total = Math.round(performance.now() - started);
    if (total >= SLOW_HOME) log.warn(label, { totalMs: total, ...parts });
  };
  return { time, report };
}

const selected = (viewer: App.Locals['user'], url: URL) => {
  const handle = url.searchParams.get('ami');
  const id = url.searchParams.get('deblocage');
  return handle && id ? unlockThreadFor(viewer, handle, id) : null;
};

export const load: PageServerLoad = async ({ locals, depends, setHeaders, url }) => {
  depends('app:sync');
  const podiumTask = homePodium();
  // Un jeu au hasard derrière l'accueil, tiré à chaque visite parmi les plus joués.
  const backdropTask = homeBackdrop();
  if (locals.user) {
    setHeaders({ 'cache-control': 'private, no-store' });
    const viewer = locals.user;
    const { time, report } = stopwatch();
    // Les recommandations sont les plus longues à calculer (jusqu'à plusieurs secondes sur le NAS)
    // et s'affichent sous la ligne de flottaison : la page part sans elles, elles suivent.
    const railTimer = stopwatch();
    const rails = Promise.all([
      railTimer.time('suggestions', suggestions(viewer.id, viewer.showAdult)),
      railTimer.time('profitable', profitableGames(viewer.id, viewer.showAdult)),
    ])
      .then(([suggested, profitable]) => {
        railTimer.report('Rangées lentes');
        return { suggested, profitable };
      })
      .catch((cause) => {
        log.error('Recommandations :', cause);
        return { suggested: null, profitable: [] };
      });
    const [
      podium,
      home,
      accounts,
      cards,
      banners,
      barelyPlayed,
      unlinked,
      friends,
      guides,
      unlocks,
      thread,
    ] = await Promise.all([
      time('podium', podiumTask),
      time('dashboard', dashboard(locals.user.id, locals.user.showAdult)),
      time('accounts', db.linkedAccount.count({ where: { userId: locals.user.id } })),
      time('cards', cardFeed(viewer.showAdult, 12, viewer.id)),
      time(
        'banners',
        podiumTask.then((podium) => homeBanners(podium[0], locals.user!.id)),
      ),
      time('barelyPlayed', barelyPlayedGame(locals.user.id, locals.user.showAdult)),
      time('unlinked', unlinkedPlatforms(locals.user.id)),
      time('friends', friendsPlaying(locals.user.id, locals.user.showAdult)),
      time('guides', homeGuides(locals.user.showAdult)),
      time('unlocks', friendUnlocks(viewer)),
      time(
        'thread',
        Promise.resolve(selected(viewer, url)).then((row) =>
          row ? loadUnlockDiscussion(viewer, row, url) : null,
        ),
      ),
    ]);
    report('Accueil connecté lent');
    const { games, tiers } = home.stats;
    const { text: tagline, barelyPlayed: aboutBarelyPlayed } = randomTagline({
      games,
      finished: tiers.reduce((sum, count) => sum + count, 0),
      closest: banners.season?.completion ?? null,
      closestName: banners.season?.name ?? null,
      barelyPlayed,
    });
    if (aboutBarelyPlayed && barelyPlayed) banners.season = toBanner(barelyPlayed);
    return {
      home,
      accounts,
      unlinked,
      cards,
      podium,
      banners,
      friends,
      unlocks,
      thread,
      rails,
      guides,
      popular: null,
      tagline,
      backdrop: await backdropTask,
    };
  }
  const [podium, games, cards, banners, guides] = await Promise.all([
    podiumTask,
    homePopularGames(),
    cardFeed(),
    podiumTask.then((podium) => homeBanners(podium[0])),
    homeGuides(),
  ]);
  return {
    home: null,
    accounts: 0,
    unlinked: [],
    friends: [],
    unlocks: [],
    thread: null,
    rails: null,
    guides,
    cards,
    podium,
    banners,
    popular: games,
    tagline: randomTagline().text,
    backdrop: await backdropTask,
  };
};

export const actions: Actions = commentActions(async ({ locals, url }) => {
  const row = await selected(locals.user, url);
  return row ? { unlockOwnerId: row.userId, unlockAchievementId: row.achievement.id } : null;
});
