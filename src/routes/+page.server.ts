import {
  cardFeed,
  homePodium,
  homePopularGames,
  dashboard,
  friendsPlaying,
  homeBackdrop,
  homeBanners,
  homeRanking,
  playerHead,
  seasonBanner,
  toBanner,
} from '#lib/server/queries';
import { linkedPlatforms } from '#lib/server/accounts';
import { friendUnlocks, loadUnlockDiscussion, unlockThreadFor } from '#lib/server/activity';
import { commentActions } from '#lib/server/comments';
import { homeGuides, popularGuidedGames } from '#lib/server/guides';
import { homeRails } from '#lib/server/home-rails';
import { randomTagline } from '#lib/taglines';
import { logger } from '#lib/logger';
import type { Actions, PageServerLoad } from './$types';

const log = logger('Accueil');

/** Au-delà, l'accueil connecté écrit au journal la durée de chaque lecture. */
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

type Viewer = NonNullable<App.Locals['user']>;

/** Tout ce qui s'affiche sous le carrousel : lu une fois le haut de page parti. */
async function readFeed(viewer: Viewer) {
  const { time, report } = stopwatch();
  const [{ recent, almost, stats }, cards, friends, guides, guided, unlocks] = await Promise.all([
    time('dashboard', dashboard(viewer.id, viewer.showAdult)),
    time('cards', cardFeed(viewer.showAdult, 12, viewer.id)),
    time('friends', friendsPlaying(viewer.id, viewer.showAdult)),
    time('guides', homeGuides(viewer.showAdult)),
    time('guided', popularGuidedGames(viewer.showAdult)),
    time('unlocks', friendUnlocks(viewer)),
  ]);
  report('Suite de l’accueil lente');
  return { recent, almost, stats, cards, friends, guides: { ...guides, popular: guided }, unlocks };
}

/** La suite de la page arrive après elle : une panne y vide une rangée, pas l'accueil. */
const later = <T, F>(task: Promise<T>, fallback: F) =>
  task.catch((cause) => {
    log.error('Suite de l’accueil :', cause);
    return fallback;
  });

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
    const top = stopwatch();
    const [podium, { leader, ranking }, head, linked, thread, backdrop] = await Promise.all([
      top.time('podium', podiumTask),
      top.time('ranking', homeRanking()),
      top.time('head', playerHead(viewer.id, viewer.showAdult)),
      top.time('linked', linkedPlatforms(viewer.id)),
      top.time(
        'thread',
        Promise.resolve(selected(viewer, url)).then((row) =>
          row ? loadUnlockDiscussion(viewer, row, url) : null,
        ),
      ),
      top.time('backdrop', backdropTask),
    ]);
    const { games, finished, closest, barelyPlayed } = head;
    const season = await seasonBanner(closest);
    top.report('Haut de l’accueil lent');
    const { text: tagline, barelyPlayed: aboutBarelyPlayed } = randomTagline({
      games,
      finished,
      closest: season?.completion ?? null,
      closestName: season?.name ?? null,
      barelyPlayed,
    });
    // Lancées seulement ici : de front avec le haut de page, elles se disputeraient le processeur
    // du NAS et le retarderaient.
    const feed = later(readFeed(viewer), null);
    const rails = later(homeRails(viewer.id, viewer.showAdult), {
      suggested: null,
      profitable: [],
    });
    return {
      member: { ...linked, feed, rails },
      cards: [],
      guides: null,
      podium,
      banners: {
        season: aboutBarelyPlayed && barelyPlayed ? toBanner(barelyPlayed) : season,
        ranking,
        leader,
      },
      thread,
      popular: null,
      tagline,
      backdrop,
    };
  }
  const [podium, games, cards, banners, guides, guided] = await Promise.all([
    podiumTask,
    homePopularGames(),
    cardFeed(),
    podiumTask.then((podium) => homeBanners(podium[0])),
    homeGuides(),
    popularGuidedGames(),
  ]);
  return {
    member: null,
    thread: null,
    guides: { ...guides, popular: guided },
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
