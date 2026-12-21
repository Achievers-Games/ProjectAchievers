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
import { getLocale } from '#lib/paraglide/runtime';
import { playerCache } from '#lib/server/public-cache';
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

/**
 * L'accueil connecté lit onze choses de front ; sur le NAS, elles s'attendaient l'une l'autre
 * (0,5 à 0,9 s mesurés le 21/12, même sans rien de neuf). Il est gardé par joueur : servi
 * aussitôt, et relu en arrière-plan après une synchronisation ; ses propres écritures
 * l'effacent (`forgetPlayer`). Au-delà de dix minutes, la page attend une lecture neuve.
 */
const HOME_TTL = 60_000;
/** Les synchronisations des autres joueurs ne le font pas relire plus d'une fois par minute. */
const HOME_MIN_AGE = 60_000;
const HOME_MAX_AGE = 10 * 60_000;

type Viewer = NonNullable<App.Locals['user']>;

async function readConnectedHome(viewer: Viewer, podium: ReturnType<typeof homePodium>) {
  const { time, report } = stopwatch();
  const [home, accounts, cards, banners, barelyPlayed, unlinked, friends, guides, unlocks] =
    await Promise.all([
      time('dashboard', dashboard(viewer.id, viewer.showAdult)),
      time('accounts', db.linkedAccount.count({ where: { userId: viewer.id } })),
      time('cards', cardFeed(viewer.showAdult, 12, viewer.id)),
      time(
        'banners',
        podium.then((rows) => homeBanners(rows[0], viewer.id)),
      ),
      time('barelyPlayed', barelyPlayedGame(viewer.id, viewer.showAdult)),
      time('unlinked', unlinkedPlatforms(viewer.id)),
      time('friends', friendsPlaying(viewer.id, viewer.showAdult)),
      time('guides', homeGuides(viewer.showAdult)),
      time('unlocks', friendUnlocks(viewer)),
    ]);
  report('Accueil connecté lent');
  return {
    at: Date.now(),
    home,
    accounts,
    cards,
    banners,
    barelyPlayed,
    unlinked,
    friends,
    guides,
    unlocks,
  };
}

async function connectedHome(viewer: Viewer, podium: ReturnType<typeof homePodium>) {
  const key = `${viewer.id}:accueil:${viewer.showAdult}:${getLocale()}`;
  const read = () =>
    playerCache.read(key, () => readConnectedHome(viewer, podium), HOME_TTL, HOME_MIN_AGE);
  const cached = await read();
  if (Date.now() - cached.at <= HOME_MAX_AGE) return cached;
  playerCache.forget(key);
  return read();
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
    const page = stopwatch();
    const [podium, bundle, thread] = await Promise.all([
      page.time('podium', podiumTask),
      page.time('home', connectedHome(viewer, podiumTask)),
      page.time(
        'thread',
        Promise.resolve(selected(viewer, url)).then((row) =>
          row ? loadUnlockDiscussion(viewer, row, url) : null,
        ),
      ),
      page.time('backdrop', backdropTask),
    ]);
    page.report('Accueil connecté : attente de la page');
    const { home, accounts, cards, barelyPlayed, unlinked, friends, guides, unlocks } = bundle;
    // Une copie : la bannière de saison change d'une visite à l'autre, le cache ne bouge pas.
    const banners = { ...bundle.banners };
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
