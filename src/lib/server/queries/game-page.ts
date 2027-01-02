import type { Game } from '#prisma';
import { db } from '../db';
import { GUIDE_ORDER, gameGuidesWhere } from '../guides';
import { publicUser, visibleGames } from './shared';

export const OFFICIAL_GUIDE = { curatedKey: { not: null }, status: 'PUBLISHED' } as const;

export const gameBySlug = (slug: string) => db.game.findUnique({ where: { slug } });

/** Les succès du jeu, rares d'abord, avec leur traduction et un éventuel guide officiel. */
export const gameAchievements = (gameId: string, locale: string) =>
  db.achievement.findMany({
    where: { gameId },
    orderBy: [{ globalRarity: { sort: 'desc', nulls: 'last' } }, { name: 'asc' }],
    select: {
      id: true,
      platformAchievementId: true,
      name: true,
      description: true,
      hidden: true,
      trophyType: true,
      globalRarity: true,
      groupId: true,
      groupName: true,
      iconUrl: true,
      iconLockedUrl: true,
      missable: true,
      translations: { where: { locale }, select: { name: true, description: true } },
      guides: { where: OFFICIAL_GUIDE, select: { id: true }, take: 1 },
    },
  });

export const gameProgress = (userId: string, gameId: string) =>
  db.userGame.findUnique({ where: { userId_gameId: { userId, gameId } } });

export const gameUnlocks = (userId: string, gameId: string) =>
  db.userAchievement.findMany({
    where: { userId, achievement: { gameId } },
    select: { achievementId: true, unlockedAt: true },
  });

export const publicPlayerCount = (gameId: string) =>
  db.userGame.count({ where: { gameId, user: { isPublic: true } } });

/** Les autres versions du jeu (même famille), avec la progression du visiteur sur chacune. */
export async function otherVersions(
  game: Pick<Game, 'id' | 'familyKey'>,
  viewer: { id: string; showAdult?: boolean } | null | undefined,
) {
  if (!game.familyKey) return [];
  const versions = await db.game.findMany({
    where: {
      familyKey: game.familyKey,
      NOT: { id: game.id },
      ...visibleGames(viewer?.showAdult),
    },
    select: {
      id: true,
      slug: true,
      name: true,
      platform: true,
      console: true,
      tier: true,
      guideReviewedAt: true,
      players: {
        where: { userId: viewer?.id ?? '' },
        select: { completion: true },
      },
    },
  });
  if (versions.length === 0) return [];
  // Compté à part : le `_count` filtré de Prisma regroupait les succès de tout le site (~160 ms)
  // avant d'en garder ceux de la famille.
  const missables = await db.achievement.groupBy({
    by: ['gameId'],
    where: { gameId: { in: versions.map((version) => version.id) }, missable: true },
    _count: { _all: true },
  });
  const counts = new Map(missables.map((row) => [row.gameId, row._count._all]));
  return versions.map((version) => ({
    ...version,
    _count: { achievements: counts.get(version.id) ?? 0 },
  }));
}

/**
 * Les jeux qui l'entourent dans l'ordre alphabétique : chaque fiche est ainsi liée par ses
 * voisines, même celle d'un jeu que personne n'affiche. Ses autres versions ont déjà leur lien.
 */
export async function neighbourGames(
  game: Pick<Game, 'id' | 'name' | 'familyKey'>,
  showAdult?: boolean,
) {
  const side = (order: 'asc' | 'desc') => {
    const past = order === 'asc' ? 'gt' : 'lt';
    return db.game.findMany({
      where: {
        ...visibleGames(showAdult),
        AND: [
          // Borne simple d'abord : l'index sur le nom part du bon endroit au lieu du début.
          { name: { [`${past}e`]: game.name } },
          { OR: [{ name: { [past]: game.name } }, { id: { [past]: game.id } }] },
          ...(game.familyKey
            ? [{ OR: [{ familyKey: null }, { familyKey: { not: game.familyKey } }] }]
            : []),
        ],
      },
      orderBy: [{ name: order }, { id: order }],
      select: { slug: true, name: true, platform: true, console: true },
      take: 4,
    });
  };
  const [before, after] = await Promise.all([side('desc'), side('asc')]);
  return [...before.reverse(), ...after];
}

/** Les guides complets du jeu, et les étapes cochées par le visiteur. */
export const gameGuides = (game: Parameters<typeof gameGuidesWhere>[0], viewerId?: string) =>
  db.guide.findMany({
    where: gameGuidesWhere(game),
    orderBy: GUIDE_ORDER,
    take: 50,
    select: {
      id: true,
      title: true,
      contentMd: true,
      steps: true,
      locale: true,
      score: true,
      curatedKey: true,
      createdAt: true,
      updatedAt: true,
      author: { select: publicUser },
      _count: { select: { checks: { where: { userId: viewerId ?? '' } } } },
    },
  });

/** Le dernier dossier Steam du joueur sur ce jeu. */
export const latestSteamReview = (userId: string, gameId: string) =>
  db.steamIntegrityReview.findFirst({
    where: { userId, gameId },
    orderBy: { openedAt: 'desc' },
    select: {
      status: true,
      suspendedAt: true,
      snapshot: true,
      proofAt: true,
      flagged: true,
      reviewOnly: true,
      rejected: true,
    },
  });

/** Parmi ces amis, ceux qui possèdent la version et qu'on peut donc comparer. */
export async function friendsOwning(gameId: string, friendIds: string[]) {
  if (!friendIds.length) return new Set<string>();
  const rows = await db.userGame.findMany({
    where: {
      gameId,
      hidden: false,
      userId: { in: friendIds },
      // Un profil privé ne se compare pas : le proposer ne mènerait qu'à une page vide.
      user: { isPublic: true },
    },
    select: { userId: true },
  });
  return new Set(rows.map((row) => row.userId));
}

/** Cache ou remontre un jeu : toutes ses versions, car elles forment une seule carte. */
export async function setGameHidden(userId: string, slug: string, hidden: boolean) {
  const game = await db.game.findUnique({ where: { slug }, select: { id: true, familyKey: true } });
  if (!game) return false;
  await db.userGame.updateMany({
    where: { userId, game: game.familyKey ? { familyKey: game.familyKey } : { id: game.id } },
    data: { hidden },
  });
  return true;
}

export const gameIdBySlug = async (slug: string) =>
  (await db.game.findUnique({ where: { slug }, select: { id: true } }))?.id ?? null;
