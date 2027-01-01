import { error } from '@sveltejs/kit';
import type { Platform, Prisma } from '#prisma';
import { m } from '#lib/paraglide/messages';
import { getLocale } from '#lib/paraglide/runtime';
import { db } from './db';
import { HEAVY_MIN_AGE, HEAVY_TTL, publicCache } from './public-cache';
import { fileReport } from './moderation/reports';
import { editionTitle } from './guide-editions';
import { countChecklist } from './markdown';
import { publicUser, visibleGames } from './queries/shared';

export { countChecklist } from './markdown';

/** Score net à partir duquel la communauté a jugé un guide mauvais : il se replie par défaut. */
export const BURIED_SCORE = -5;

/** Un guide officiel ne se replie jamais : l'équipe en répond. */
export const isBuried = (guide: { score: number; curatedKey: string | null }) =>
  guide.curatedKey === null && guide.score <= BURIED_SCORE;

/** Les guides officiels d'abord, puis les mieux notés ; à égalité, le premier écrit. */
export const GUIDE_ORDER = [
  { curatedKey: { sort: 'asc', nulls: 'last' } },
  { score: 'desc' },
  { createdAt: 'asc' },
] satisfies Prisma.GuideOrderByWithRelationInput[];

/** Les guides de jeu valent pour toutes les versions du jeu : elles partagent leurs succès. */
export const gameGuidesWhere = (game: { id: string; familyKey: string | null }) =>
  ({
    status: 'PUBLISHED',
    game: game.familyKey ? { familyKey: game.familyKey } : { id: game.id },
  }) satisfies Prisma.GuideWhereInput;

/**
 * Un vote par joueur : voter pareil le retire, voter l'inverse le remplace.
 * Rend le nouveau score, ou `null` si le guide n'est plus publié.
 */
export async function voteGuide(guideId: string, userId: string, value: 1 | -1) {
  return db.$transaction(async (tx) => {
    // Le verrou fait passer les votes d'un même guide l'un après l'autre : chaque total les voit tous.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Guide" WHERE "id" = ${guideId} AND "status" = 'PUBLISHED' FOR UPDATE`;
    if (!locked.length) return null;
    const key = { guideId_userId: { guideId, userId } };
    const current = await tx.guideVote.findUnique({ where: key });
    if (current?.value === value) await tx.guideVote.delete({ where: key });
    else {
      await tx.guideVote.upsert({
        where: key,
        update: { value },
        create: { guideId, userId, value },
      });
    }
    const { _sum } = await tx.guideVote.aggregate({ where: { guideId }, _sum: { value: true } });
    const score = _sum.value ?? 0;
    await tx.guide.update({ where: { id: guideId }, data: { score } });
    return { score, myVote: current?.value === value ? 0 : value };
  });
}

/** Les modérateurs et les administrateurs reprennent les guides officiels depuis le site. */
export const canEditOfficial = (user: { role: string } | null | undefined) =>
  user?.role === 'MODERATOR' || user?.role === 'ADMIN';

/**
 * Les guides qu'un joueur peut reprendre : les siens, ou les officiels s'il modère. Un guide
 * officiel ne se supprime pas depuis le site : seul le dépôt le retire.
 */
export const editableGuides = (user: { id: string; role: string }) =>
  ({
    status: 'PUBLISHED',
    OR: [
      { authorId: user.id, curatedKey: null },
      ...(canEditOfficial(user) ? [{ curatedKey: { not: null } }] : []),
    ],
  }) satisfies Prisma.GuideWhereInput;

type GuideGame = { id: string; familyKey: string | null };

/** Le guide existe et appartient à une version de ce jeu : une autre adresse ne l'ouvre pas. */
export async function guideOfGame(id: string, game: GuideGame) {
  return (await db.guide.count({ where: { id, ...gameGuidesWhere(game) } })) > 0;
}

/** L'auteur reprend son guide ; un modérateur reprend aussi les guides officiels. */
export function editableGuide(id: string, user: { id: string; role: string }, game: GuideGame) {
  return db.guide.findFirst({
    where: { AND: [{ id, ...gameGuidesWhere(game) }, editableGuides(user)] },
    select: { id: true, title: true, contentMd: true, curatedKey: true },
  });
}

export function createGuide(
  gameId: string,
  authorId: string,
  data: { title: string; contentMd: string; locale: string },
) {
  return db.guide.create({
    data: { gameId, authorId, ...data, steps: countChecklist(data.contentMd) },
    select: { id: true },
  });
}

/**
 * Un guide tel que sa page le montre : son auteur, la version de ce jeu où il a été écrit, et
 * pour le lecteur connecté son vote et ses cases cochées. La traduction dans `locale` y est
 * jointe si elle existe déjà.
 */
export function guideForPage(
  id: string,
  game: GuideGame,
  viewerId: string | undefined,
  locale: string,
) {
  return db.guide.findFirst({
    where: { id, ...gameGuidesWhere(game) },
    include: {
      author: { select: publicUser },
      game: { select: { slug: true } },
      votes: viewerId ? { where: { userId: viewerId }, select: { value: true } } : false,
      checks: viewerId ? { where: { userId: viewerId }, select: { item: true } } : false,
      translations: { where: { locale }, select: { contentMd: true }, take: 1 },
    },
  });
}

/** Le texte original d'un guide, pour le traduire à la demande. */
export function guideSource(id: string, game: GuideGame) {
  return db.guide.findFirst({
    where: { id, ...gameGuidesWhere(game) },
    select: { contentMd: true, curatedKey: true },
  });
}

/** Le texte change : ses traductions ne valent plus, les votes restent acquis. */
export async function editGuide(
  id: string,
  user: { id: string; role: string },
  data: { contentMd: string; title?: string | null },
) {
  return db.$transaction(async (tx) => {
    const own = await tx.guide.count({ where: { id, ...editableGuides(user) } });
    if (!own) return false;
    await tx.contentTranslation.deleteMany({ where: { guideId: id } });
    await tx.guide.update({
      where: { id },
      data: { ...data, steps: countChecklist(data.contentMd) },
    });
    return true;
  });
}

/** Rien n'est gardé du texte : le guide reste seulement pour que ses signalements aboutissent. */
export async function deleteGuide(id: string, authorId: string) {
  await db.contentTranslation.deleteMany({ where: { guideId: id, guide: { authorId } } });
  const { count } = await db.guide.updateMany({
    where: { id, authorId, curatedKey: null },
    data: { status: 'DELETED', contentMd: '', title: null },
  });
  return count > 0;
}

/** Coche ou décoche une case d'un guide publié. */
export async function checkGuideItem(
  guideId: string,
  userId: string,
  item: number,
  checked: boolean,
) {
  const guide = await db.guide.count({ where: { id: guideId, status: 'PUBLISHED' } });
  if (!guide) return false;
  if (checked) {
    await db.guideCheck.createMany({ data: [{ guideId, item, userId }], skipDuplicates: true });
  } else {
    await db.guideCheck.deleteMany({ where: { guideId, item, userId } });
  }
  return true;
}

/** Un signalement par joueur et par guide : le renvoyer met la raison à jour. */
export async function reportGuide(guideId: string, reporterId: string, reason: string) {
  if (!(await db.guide.count({ where: { id: guideId } }))) return false;
  await fileReport(reporterId, 'GUIDE', guideId, reason);
  return true;
}

/** Le jeu d'une page de guide, avec ce qu'il faut pour retrouver les guides de ses versions. */
export async function guideGame(slug: string, user: App.Locals['user']) {
  const game = await db.game.findUnique({
    where: { slug },
    select: {
      id: true,
      name: true,
      slug: true,
      familyKey: true,
      adultOnly: true,
      platform: true,
      platformGameId: true,
    },
  });
  if (!game || (game.adultOnly && !user?.showAdult)) error(404, m.game_not_found());
  return game;
}

/** Score net qu'un guide de la communauté doit atteindre pour paraître sur l'accueil. */
export const HOME_GUIDE_SCORE = 1;
const HOME_GUIDES = 5;

/**
 * Les derniers guides de jeu pour l'accueil : les officiels, et ceux de la communauté que les
 * votes ont jugés utiles. Un guide pas encore noté reste sur sa fiche jusqu'à son premier avis.
 */
export async function homeGuides(showAdult = false) {
  const locale = getLocale();
  const select = {
    id: true,
    title: true,
    score: true,
    createdAt: true,
    author: { select: publicUser },
    game: { select: { slug: true, name: true, headerUrl: true } },
  } satisfies Prisma.GuideSelect;
  const where = {
    status: 'PUBLISHED',
    gameId: { not: null },
    game: visibleGames(showAdult),
  } satisfies Prisma.GuideWhereInput;
  const [official, community] = await Promise.all([
    db.guide.findMany({
      where: { ...where, curatedKey: { not: null } },
      orderBy: { createdAt: 'desc' },
      take: HOME_GUIDES,
      select: { ...select, curatedKey: true, locale: true, steps: true },
    }),
    db.guide.findMany({
      where: { ...where, curatedKey: null, score: { gte: HOME_GUIDE_SCORE } },
      orderBy: { createdAt: 'desc' },
      take: HOME_GUIDES,
      select,
    }),
  ]);
  return {
    official: official.map(({ curatedKey, steps, locale: language, ...guide }) => ({
      ...guide,
      title: editionTitle({ ...guide, curatedKey, steps, locale: language }, locale),
    })),
    community,
  };
}

const readGuideIndex = async (showAdult: boolean) => {
  const game = {
    select: {
      slug: true,
      name: true,
      platform: true,
      console: true,
      headerUrl: true,
      _count: { select: { players: true } },
    },
  } satisfies Prisma.GameDefaultArgs;
  const [guides, counts] = await Promise.all([
    db.guide.findMany({
      where: {
        status: 'PUBLISHED',
        game: visibleGames(showAdult),
        // Les guides que les votes ont repliés (`isBuried`) ne se mettent pas en avant.
        OR: [{ curatedKey: { not: null } }, { score: { gt: BURIED_SCORE } }],
      },
      orderBy: GUIDE_ORDER,
      select: {
        id: true,
        title: true,
        locale: true,
        curatedKey: true,
        steps: true,
        game,
      },
    }),
    db.$queryRaw<
      { slug: string; name: string; platform: Platform; console: string | null; guides: number }[]
    >`
      SELECT g.slug, g.name, g.platform, g.console, count(DISTINCT a.id)::int AS guides
      FROM "Guide" x
      JOIN "Achievement" a ON a.id = x."achievementId"
      JOIN "Game" g ON g.id = a."gameId"
      WHERE x.status = 'PUBLISHED' AND (${showAdult} OR NOT g."adultOnly")
      GROUP BY g.id
      ORDER BY guides DESC, g.name, g.slug`,
  ]);
  return {
    guides: guides.flatMap(({ game, ...guide }) => (game ? [{ ...guide, game }] : [])),
    counts,
  };
};

/**
 * Tous les jeux qui ont un guide, une lecture partagée par l'accueil et la page des guides. Environ
 * 130 ms sur le NAS : les synchronisations ne la relancent pas plus d'une fois toutes les deux minutes.
 */
const guideIndex = (showAdult: boolean) =>
  publicCache.read(
    `guides:${showAdult}`,
    () => readGuideIndex(showAdult),
    HEAVY_TTL,
    HEAVY_MIN_AGE,
  );

/** La page des guides : les guides complets par nom de jeu, puis les jeux guidés succès par succès. */
export async function allGuides(showAdult = false) {
  const locale = getLocale();
  const { guides, counts } = await guideIndex(showAdult);
  const { compare } = new Intl.Collator(locale, { numeric: true });
  return {
    guides: guides
      .map(({ id, steps, game: { _count, ...game }, ...guide }) => ({
        id,
        steps,
        title: editionTitle({ ...guide, steps }, locale) ?? game.name,
        game,
      }))
      .sort((a, b) => compare(a.game.name, b.game.name)),
    byAchievement: counts,
  };
}

const POPULAR_GUIDED = 12;

/** Les jeux les plus joués du site parmi ceux qui ont un guide complet, pour l'accueil. */
export async function popularGuidedGames(showAdult = false) {
  const { guides } = await guideIndex(showAdult);
  const games = new Map(guides.map(({ game }) => [game.slug, game]));
  return [...games.values()]
    .sort((a, b) => b._count.players - a._count.players || a.name.localeCompare(b.name))
    .slice(0, POPULAR_GUIDED)
    .map(({ slug, name }) => ({ slug, name }));
}
