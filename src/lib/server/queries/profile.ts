import { db } from '../db';
import { bestCards, chosenCards, profileCards } from './library';
import { userStats } from './stats';
import { artBySlug, toBanner, type GameArt } from './banners';
import { MAX_SHOWCASE, cardSelect, publicUser, visibleGames } from './shared';
import { friendIds } from '../social/friends';

/** Les rangées de l'accueil défilent comme le direct : douze cartes chacune. */
export const HOME_RAIL = 12;

export async function dashboard(userId: string, showAdult = false) {
  const [recent, almost, stats] = await Promise.all([
    db.userGame.findMany({
      where: {
        userId,
        hidden: false,
        game: visibleGames(showAdult),
        lastUnlockedAt: { not: null },
      },
      orderBy: { lastUnlockedAt: 'desc' },
      take: HOME_RAIL,
      select: cardSelect,
    }),
    db.userGame.findMany({
      where: {
        userId,
        hidden: false,
        game: visibleGames(showAdult),
        completion: { gte: 50, lt: 100 },
      },
      orderBy: { completion: 'desc' },
      take: HOME_RAIL,
      select: cardSelect,
    }),
    userStats(userId),
  ]);
  return { recent, almost, stats };
}

interface ChosenGame {
  name: string;
  slug: string;
  headerUrl: string | null;
  artUrl: string | null;
  heroUrl: string | null;
  platform: string;
  adultOnly: boolean;
  players: unknown[];
}

/** Un jeu choisi pour habiller le profil, avec de quoi vérifier que le joueur l'a toujours. */
export const chosenGameSelect = (handle: string) =>
  ({
    select: {
      name: true,
      slug: true,
      headerUrl: true,
      artUrl: true,
      heroUrl: true,
      platform: true,
      adultOnly: true,
      // Un jeu masqué ou perdu depuis ne s'affiche plus.
      players: { where: { user: { handle }, hidden: false }, select: { gameId: true } },
    },
  }) as const;

export type ProfileBackground =
  | ({ kind: 'game' } & ReturnType<typeof toBanner>)
  | { kind: 'steam'; images: string[]; motion: string | null };

/** Ce que le joueur a choisi pour une image de son profil : le fond, ou la bannière. */
export interface ArtChoice {
  off: boolean;
  steam: boolean;
  game: ChosenGame | null;
}

export type SteamArt = { backgroundUrl: string | null; backgroundMotionUrl: string | null } | null;

/**
 * Une image du profil, dans l'ordre : le fond équipé sur Steam si le joueur l'a voulu et que
 * Steam en donne un ; le jeu choisi, s'il l'a toujours et que le visiteur peut le voir ; sinon
 * la première carte de la vitrine. Rien si le joueur l'a retirée.
 */
export function profileArt(
  choice: ArtChoice,
  steam: SteamArt,
  showcase: ({ name: string; slug: string; headerUrl: string | null } & GameArt)[],
  showAdult: boolean,
  use: 'banner' | 'background',
): ProfileBackground | null {
  if (choice.off) return null;
  if (choice.steam && steam?.backgroundUrl) {
    return { kind: 'steam', images: [steam.backgroundUrl], motion: steam.backgroundMotionUrl };
  }
  const chosen = choice.game;
  // Sans capture ni bandeau Steam, le jeu choisi n'aurait qu'une icône de trophée à étirer.
  const large = chosen
    ? Boolean(chosen.artUrl || chosen.heroUrl) || chosen.platform === 'STEAM'
    : false;
  const usable =
    chosen?.headerUrl && large && chosen.players.length > 0 && (showAdult || !chosen.adultOnly)
      ? chosen
      : showcase.find((card) => card.headerUrl);
  return usable?.headerUrl
    ? { kind: 'game', ...toBanner({ ...usable, headerUrl: usable.headerUrl }, use) }
    : null;
}

/**
 * Une tuile par jeu : la version déjà choisie si elle en fait partie, sinon celle de Steam, qui a
 * une grande image ; à défaut, la première lue.
 */
export function onePerFamily<T extends { id: string; platform: string; familyKey: string | null }>(
  games: T[],
  chosenId: string | null,
) {
  const kept = new Map<string, T>();
  for (const game of games) {
    const family = game.familyKey ?? game.id;
    const current = kept.get(family);
    const better =
      !current ||
      game.id === chosenId ||
      (current.id !== chosenId && current.platform !== 'STEAM' && game.platform === 'STEAM');
    if (better) kept.set(family, game);
  }
  return [...kept.values()];
}

export async function userProfile(handle: string, viewerId: string | null, showAdult = false) {
  const user = await db.user.findUnique({
    where: { handle },
    select: {
      id: true,
      ...publicUser,
      showcaseCustom: true,
      profileTitle: true,
      backgroundOff: true,
      backgroundSteam: true,
      backgroundGame: chosenGameSelect(handle),
      bannerOff: true,
      bannerReward: true,
      bannerSteam: true,
      bannerGame: chosenGameSelect(handle),
      isPublic: true,
      createdAt: true,
      clanMember: { select: { clan: { select: { name: true, slug: true } } } },
      accounts: {
        where: { provider: { notIn: ['DISCORD', 'GOOGLE'] } },
        select: {
          provider: true,
          displayName: true,
          profileUrl: true,
          playtimeHidden: true,
          backgroundUrl: true,
          backgroundMotionUrl: true,
        },
      },
    },
  });
  if (!user || (!user.isPublic && user.id !== viewerId)) return null;

  const [stats, library, pins, recent] = await Promise.all([
    userStats(user.id),
    profileCards(user.id, showAdult),
    db.pinnedGame.findMany({
      where: { userId: user.id },
      orderBy: { position: 'asc' },
      select: { game: { select: { slug: true } } },
    }),
    db.userAchievement.findMany({
      where: {
        userId: user.id,
        achievement: {
          game: {
            ...visibleGames(showAdult),
            players: { none: { userId: user.id, hidden: true } },
          },
        },
      },
      orderBy: { unlockedAt: 'desc' },
      take: 8,
      select: {
        unlockedAt: true,
        achievement: {
          select: {
            id: true,
            name: true,
            iconUrl: true,
            globalRarity: true,
            game: { select: { name: true, slug: true } },
          },
        },
      },
    }),
  ]);
  const cards = bestCards(library);
  const chosen = chosenCards(
    cards,
    pins.map((pin) => pin.game.slug),
  );
  // Une sélection vide ou masquée au visiteur ne laisse pas une vitrine vide.
  const showcase = (user.showcaseCustom && chosen.length ? chosen : cards).slice(0, MAX_SHOWCASE);
  // La carte numéro 1 habille le profil par défaut : sa capture plein écran, si Steam en a une.
  const featured = showcase.find((card) => card.headerUrl);
  const art = await artBySlug(featured ? [featured.slug] : []);
  const dressed = featured ? [{ ...featured, ...art.get(featured.slug) }] : [];
  // Le choix brut du fond reste au serveur : un jeu adulte choisi ne doit pas fuiter au visiteur.
  const {
    backgroundGame,
    backgroundOff,
    backgroundSteam,
    bannerGame,
    bannerReward,
    bannerOff,
    bannerSteam,
    accounts,
    ...shown
  } = user;
  const steam = accounts.find((account) => account.provider === 'STEAM') ?? null;
  return {
    user: {
      ...shown,
      // Le fond Steam ne sert qu'à la bannière : la liste des comptes n'en a pas besoin.
      accounts: accounts.map(({ provider, displayName, profileUrl, playtimeHidden }) => ({
        provider,
        displayName,
        profileUrl,
        playtimeHidden,
      })),
    },
    stats,
    showcase,
    rewardBanner: bannerReward,
    // La bannière et le fond se choisissent chacun de leur côté.
    banner: profileArt(
      { off: bannerOff, steam: bannerSteam, game: bannerGame },
      steam,
      dressed,
      showAdult,
      'banner',
    ),
    background: profileArt(
      { off: backgroundOff, steam: backgroundSteam, game: backgroundGame },
      steam,
      dressed,
      showAdult,
      'background',
    ),
    games: library.slice(0, 24),
    recent,
  };
}

/**
 * Les derniers jeux lancés par les amis du joueur. Un jeu qu'un ami a retiré de sa bibliothèque
 * n'y apparaît pas.
 */
export async function friendsPlaying(userId: string, showAdult = false) {
  const friends = await friendIds(userId);
  if (!friends.length) return [];
  return db.userGame.findMany({
    where: {
      userId: { in: friends },
      hidden: false,
      lastPlayedAt: { not: null },
      game: visibleGames(showAdult),
    },
    orderBy: { lastPlayedAt: 'desc' },
    take: HOME_RAIL,
    select: { ...cardSelect, lastPlayedAt: true, user: { select: publicUser } },
  });
}

/** Compare deux joueurs sur les jeux qu'ils possèdent tous les deux. */
export async function compareUsers(a: string, b: string, showAdult = false) {
  const [left, right] = await Promise.all([
    db.userGame.findMany({
      where: { userId: a, hidden: false, game: visibleGames(showAdult) },
      select: cardSelect,
    }),
    db.userGame.findMany({
      where: { userId: b, hidden: false, game: visibleGames(showAdult) },
      select: cardSelect,
    }),
  ]);
  const rightByGame = new Map(right.map((row) => [row.game.id, row]));
  return left
    .flatMap((row) => {
      const other = rightByGame.get(row.game.id);
      return other ? [{ game: row.game, left: row, right: other }] : [];
    })
    .sort((x, y) => x.game.name.localeCompare(y.game.name, 'fr'));
}
