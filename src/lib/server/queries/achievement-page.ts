import { db } from '../db';
import { GUIDE_ORDER } from '../guides';
import { announce } from '../indexnow';
import { countChecklist } from '../markdown';
import { publicUser, visibleGames } from './shared';

/** Le succès, son jeu, et la date à laquelle le visiteur l'a obtenu. */
export const achievementPage = (id: string, viewerId?: string) =>
  db.achievement.findUnique({
    where: { id },
    include: {
      game: {
        select: {
          id: true,
          name: true,
          slug: true,
          adultOnly: true,
          platform: true,
          platformGameId: true,
          familyKey: true,
        },
      },
      unlocks: viewerId ? { where: { userId: viewerId }, select: { unlockedAt: true } } : false,
    },
  });

/** Les guides publiés du succès, avec le vote, les cases cochées et la traduction du visiteur. */
export const achievementGuides = (achievementId: string, locale: string, viewerId?: string) =>
  db.guide.findMany({
    where: { achievementId, status: 'PUBLISHED' },
    orderBy: GUIDE_ORDER,
    include: {
      author: { select: publicUser },
      votes: viewerId ? { where: { userId: viewerId }, select: { value: true } } : false,
      checks: viewerId ? { where: { userId: viewerId }, select: { item: true } } : false,
      translations: { where: { locale }, select: { contentMd: true }, take: 1 },
    },
  });

export const publicUnlockerCount = (achievementId: string) =>
  db.userAchievement.count({ where: { achievementId, user: { isPublic: true } } });

/**
 * D'autres succès du jeu qui ont un guide, voisins de celui-ci : au-delà des soixante premiers,
 * la fiche du jeu ne les montre pas d'emblée. À demander pour un succès qui a lui-même un guide :
 * un très gros jeu sans guide serait parcouru en entier pour rien.
 */
export async function neighbourGuides(achievement: {
  gameId: string;
  platformAchievementId: string;
}) {
  const { gameId, platformAchievementId: key } = achievement;
  const side = (order: 'asc' | 'desc') =>
    db.achievement.findMany({
      where: {
        gameId,
        platformAchievementId: order === 'asc' ? { gt: key } : { lt: key },
        hidden: false,
        guides: { some: { status: 'PUBLISHED' } },
      },
      // L'ordre de l'index du jeu. Trié par `id`, PostgreSQL suivait parfois la clé primaire et
      // lisait les succès de tout le site : jusqu'à 6 secondes.
      orderBy: { platformAchievementId: order },
      select: { id: true, name: true },
      take: 4,
    });
  const [before, after] = await Promise.all([side('desc'), side('asc')]);
  return [...before.reverse(), ...after];
}

export const achievementExists = async (id: string) =>
  (await db.achievement.count({ where: { id } })) > 0;

/** Publie le guide d'un joueur sur un succès. `false` : le succès n'existe plus. */
export async function publishAchievementGuide(
  achievementId: string,
  authorId: string,
  contentMd: string,
  locale: string,
) {
  const target = await db.achievement.findUnique({
    where: { id: achievementId },
    select: { hidden: true, game: { select: { adultOnly: true } } },
  });
  if (!target) return false;
  await db.guide.create({
    data: { achievementId, authorId, contentMd, locale, steps: countChecklist(contentMd) },
  });
  // Mêmes règles que le plan du site : ni succès caché, ni jeu réservé aux adultes.
  if (!target.hidden && !target.game.adultOnly) announce(`/succes/${achievementId}`);
  return true;
}

/**
 * Le texte d'un guide ou d'un commentaire publié sur ce succès, à traduire. Comme la page, un jeu
 * réservé aux adultes reste introuvable pour qui ne les affiche pas.
 */
export async function translationSource(
  achievementId: string,
  targetType: 'GUIDE' | 'COMMENT',
  targetId: string,
  showAdult?: boolean,
) {
  const where = {
    id: targetId,
    achievementId,
    status: 'PUBLISHED' as const,
    achievement: { game: visibleGames(showAdult) },
  };
  if (targetType === 'GUIDE') {
    const guide = await db.guide.findFirst({
      where,
      select: { contentMd: true, curatedKey: true },
    });
    return guide && { contentMd: guide.contentMd, official: guide.curatedKey !== null };
  }
  const comment = await db.comment.findFirst({ where, select: { contentMd: true } });
  return comment && { contentMd: comment.contentMd, official: false };
}
