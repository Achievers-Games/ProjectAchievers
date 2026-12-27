import { fail, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { Prisma, type Game } from '#prisma';
import { logger } from '#lib/logger';
import { censor } from '#lib/profanity';
import { m } from '#lib/paraglide/messages';
import { getLocale } from '#lib/paraglide/runtime';
import { REVIEWS_STEP } from '#lib/reviews';
import { requireLogin } from './auth';
import { db } from './db';
import { renderMarkdown } from './markdown';
import { fileReport } from './moderation/reports';
import { publicUser } from './queries/shared';
import { rateLimit } from './rate-limit';
import { canTranslate, translateContent, translationQuota } from './translate';

/**
 * Les avis des joueurs. Un jeu existe en plusieurs versions (Steam, PS5…) : l'avis se donne depuis
 * l'une d'elles et vaut pour toutes, un seul par joueur.
 */
const log = logger('Avis');

type Version = Pick<Game, 'id' | 'familyKey'>;

export type Difficulty = 'facile' | 'moyen' | 'difficile';

/** Bornes de la difficulté moyenne : la première comprise, la seconde exclue. */
export const DIFFICULTY_RANGES: Record<Difficulty, [number, number]> = {
  facile: [0, 4],
  moyen: [4, 7],
  difficile: [7, 11],
};

/** Toutes les versions d'un jeu. */
const familyOf = (game: Version): Prisma.GameWhereInput =>
  game.familyKey ? { familyKey: game.familyKey } : { id: game.id };

/** Au classement, un avis isolé pèse peu : chaque jeu part avec trois avis fictifs à 12. */
const PRIOR = { count: 3, rating: 12 };

/**
 * Par famille de jeux : note et difficulté moyennes, nombre d'avis et `rank`, la note pondérée qui
 * sert au tri. Deux versions notées par le même joueur ne comptent qu'une fois. Calculé à chaque
 * lecture : changer un jeu de famille ne laisse ainsi aucune moyenne périmée.
 */
export const reviewStats = (scope: Prisma.Sql = Prisma.sql`true`) => Prisma.sql`
  SELECT family, avg(rating)::float8 AS rating, avg(difficulty)::float8 AS difficulty,
    count(*)::int AS count,
    ((sum(rating) + ${PRIOR.count * PRIOR.rating}::int) / (count(*) + ${PRIOR.count}::int))::float8 AS rank
  FROM (
    SELECT DISTINCT ON (family, r."userId") COALESCE(g."familyKey", g.id) AS family, r.rating, r.difficulty
    FROM "GameReview" r JOIN "Game" g ON g.id = r."gameId"
    WHERE r.status = 'PUBLISHED' AND ${scope}
    ORDER BY family, r."userId", r."updatedAt" DESC
  ) latest
  GROUP BY family`;

/** Les jeux qui ont un avis, toutes versions comprises, dans l'ordre demandé. */
export async function ratedGames(options: {
  sort: 'note' | 'difficulte';
  direction: 'asc' | 'desc';
  difficulty?: Difficulty;
}) {
  const direction = options.direction === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  const [from, to] = options.difficulty ? DIFFICULTY_RANGES[options.difficulty] : [0, 0];
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT g.id
    FROM (${reviewStats()}) s JOIN "Game" g ON COALESCE(g."familyKey", g.id) = s.family
    WHERE ${options.difficulty ? Prisma.sql`s.difficulty >= ${from} AND s.difficulty < ${to}` : Prisma.sql`true`}
      ${options.sort === 'difficulte' ? Prisma.sql`AND s.difficulty IS NOT NULL` : Prisma.empty}
    ORDER BY ${options.sort === 'note' ? Prisma.sql`s.rank` : Prisma.sql`s.difficulty`} ${direction},
      s.count DESC, g.name, g.id`;
  return rows.map(({ id }) => id);
}

export interface ReviewSummary {
  rating: number;
  difficulty: number | null;
  count: number;
}

/** La moyenne affichée sur les cartes d'une liste. */
export async function reviewsOfGames(ids: string[]) {
  if (!ids.length) return new Map<string, ReviewSummary>();
  const rows = await db.$queryRaw<(ReviewSummary & { id: string })[]>`
    SELECT shown.id, s.rating, s.difficulty, s.count
    FROM "Game" shown
    JOIN (${reviewStats(Prisma.sql`COALESCE(g."familyKey", g.id) IN (
      SELECT COALESCE("familyKey", id) FROM "Game" WHERE id = ANY(${ids}::text[])
    )`)}) s ON s.family = COALESCE(shown."familyKey", shown.id)
    WHERE shown.id = ANY(${ids}::text[])`;
  return new Map(rows.map(({ id, ...summary }) => [id, summary]));
}

const played = { OR: [{ unlockedCount: { gt: 0 } }, { playtimeMinutes: { gt: 0 } }] };

/** La version que le joueur a le plus avancée, ou `null` s'il n'a joué à aucune. */
async function playedVersion(userId: string, game: Version) {
  const versions = await db.userGame.findMany({
    where: { userId, game: familyOf(game), ...played },
    orderBy: [{ completion: 'desc' }, { playtimeMinutes: 'desc' }, { gameId: 'asc' }],
    select: { gameId: true },
  });
  return (versions.find((version) => version.gameId === game.id) ?? versions[0])?.gameId ?? null;
}

/** L'avis du joueur, quelle que soit la version depuis laquelle il l'a donné. */
const ownReview = (userId: string, game: Version) =>
  db.gameReview.findFirst({
    where: { userId, game: familyOf(game) },
    orderBy: { updatedAt: 'desc' },
  });

/** Tout ce que la fiche d'un jeu montre des avis. Un avis de plus que `limit` quand il en reste. */
export async function gameReviews(game: Version, user: App.Locals['user'], limit = REVIEWS_STEP) {
  const viewerId = user?.id;
  const locale = getLocale();
  const family = game.familyKey ?? game.id;
  const clean = (text: string, from: string | null) =>
    user?.allowProfanity ? text : censor(text, from);

  const [[summary], histogram, rows, mine, canReview] = await Promise.all([
    db.$queryRaw<(ReviewSummary & { family: string })[]>(
      reviewStats(Prisma.sql`COALESCE(g."familyKey", g.id) = ${family}`),
    ),
    db.$queryRaw<{ step: number; count: number }[]>`
      SELECT LEAST(floor(rating / 4), 4)::int AS step, count(*)::int AS count
      FROM (
        SELECT DISTINCT ON (r."userId") r.rating
        FROM "GameReview" r JOIN "Game" g ON g.id = r."gameId"
        WHERE r.status = 'PUBLISHED' AND COALESCE(g."familyKey", g.id) = ${family}
        ORDER BY r."userId", r."updatedAt" DESC
      ) latest
      GROUP BY step`,
    db.gameReview.findMany({
      where: {
        game: familyOf(game),
        status: 'PUBLISHED',
        contentMd: { not: null },
        ...(viewerId && {
          userId: { not: viewerId },
          user: {
            blocks: { none: { blockedId: viewerId } },
            blockedBy: { none: { blockerId: viewerId } },
          },
        }),
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: limit + 1,
      include: {
        user: {
          select: {
            ...publicUser,
            id: true,
            isPublic: true,
            accounts: { where: { playtimeHidden: true }, select: { provider: true } },
          },
        },
        game: { select: { platform: true, console: true } },
        translations: { where: { locale }, select: { contentMd: true }, take: 1 },
      },
    }),
    viewerId ? ownReview(viewerId, game) : null,
    viewerId ? playedVersion(viewerId, game) : null,
  ]);

  // Où en est l'auteur sur la version notée : jamais pour un profil privé ou un jeu caché.
  const progress = rows.length
    ? await db.userGame.findMany({
        where: {
          hidden: false,
          user: { isPublic: true },
          OR: rows.map((row) => ({ userId: row.userId, gameId: row.gameId })),
        },
        select: { userId: true, gameId: true, completion: true, playtimeMinutes: true },
      })
    : [];
  const progressOf = new Map(progress.map((row) => [`${row.userId}:${row.gameId}`, row]));

  const entries = rows.slice(0, limit).map((row) => {
    const foreign = canTranslate() && Boolean(row.locale) && row.locale !== locale;
    const cached = foreign ? row.translations[0]?.contentMd : undefined;
    const reached = progressOf.get(`${row.userId}:${row.gameId}`);
    const hiddenTime = row.user.accounts.some(({ provider }) => provider === row.game.platform);
    const { handle, displayName, avatarUrl, avatarMotionUrl, frame, frameMotionUrl } = row.user;
    return {
      id: row.id,
      author: { handle, displayName, avatarUrl, avatarMotionUrl, frame, frameMotionUrl },
      updatedAt: row.updatedAt,
      rating: row.rating,
      difficulty: row.difficulty,
      edition: row.game,
      completion: reached?.completion ?? null,
      playtimeMinutes: hiddenTime ? 0 : (reached?.playtimeMinutes ?? 0),
      html: renderMarkdown(clean(row.contentMd ?? '', row.locale)),
      // Seul un membre demande une traduction d'office : les robots épuisaient le quota.
      autoTranslate: foreign && Boolean(viewerId),
      translatedHtml: cached ? renderMarkdown(clean(cached, locale)) : null,
    };
  });
  const steps = new Map(histogram.map(({ step, count }) => [step, count]));
  return {
    summary: summary
      ? { rating: summary.rating, difficulty: summary.difficulty, count: summary.count }
      : null,
    /** Répartition des notes : 0-4, 4-8, 8-12, 12-16 et 16-20. */
    histogram: [0, 1, 2, 3, 4].map((step) => steps.get(step) ?? 0),
    entries,
    more: rows.length > limit,
    mine: mine && {
      rating: mine.rating,
      difficulty: mine.difficulty,
      contentMd: mine.contentMd ?? '',
      hidden: mine.status === 'HIDDEN',
    },
    canReview: canReview !== null,
    canTranslate: canTranslate(),
  };
}

export type ReviewEntry = Awaited<ReturnType<typeof gameReviews>>['entries'][number];

/** Une note au demi-point ; « 15,5 » s'écrit aussi avec une virgule. */
const score = (max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,2}([.,]\d)?$/)
    .transform((value) => Number(value.replace(',', '.')))
    .refine((value) => value <= max && Number.isInteger(value * 2));

const reviewSchema = z.object({
  rating: score(20),
  difficulty: z.union([z.literal('').transform(() => null), score(10)]),
  content: z
    .string()
    .trim()
    .max(4_000)
    .transform((text) => text || null),
});

const reasonSchema = z.string().trim().min(3).max(500);

const gameOf = (event: RequestEvent) =>
  db.game.findUnique({
    where: { slug: event.params.slug ?? '' },
    select: { id: true, familyKey: true },
  });

/** Les actions de formulaire des avis, à étaler dans celles de la fiche du jeu. */
export const reviewActions = {
  review: async (event: RequestEvent) => {
    const user = requireLogin(event.locals, event.url.pathname);
    const form = await event.request.formData();
    const parsed = reviewSchema.safeParse({
      rating: form.get('rating') ?? '',
      difficulty: form.get('difficulty') ?? '',
      content: form.get('content') ?? '',
    });
    if (!parsed.success) return fail(400, { error: m.review_invalid() });
    if (!rateLimit(`avis:${user.id}`, 10, 60_000)) return fail(429, { error: m.too_fast() });
    const game = await gameOf(event);
    if (!game) return fail(404, { error: m.game_not_found() });
    const gameId = await playedVersion(user.id, game);
    if (!gameId) return fail(403, { error: m.review_play_first() });

    const { rating, difficulty, content } = parsed.data;
    const current = await ownReview(user.id, game);
    // Un nouveau texte repart sans traduction ; un avis masqué par la modération le reste.
    const rewritten = current?.contentMd !== content;
    const data = {
      rating,
      difficulty,
      contentMd: content,
      ...(rewritten && { locale: getLocale() }),
    };
    if (current) {
      await db.$transaction([
        db.gameReview.update({ where: { id: current.id }, data }),
        ...(rewritten
          ? [db.contentTranslation.deleteMany({ where: { reviewId: current.id } })]
          : []),
      ]);
    } else {
      // Un double clic envoie deux fois le même avis : le second met le premier à jour.
      await db.gameReview.upsert({
        where: { userId_gameId: { userId: user.id, gameId } },
        update: data,
        create: { ...data, userId: user.id, gameId },
      });
    }
    return { success: m.review_saved() };
  },

  deleteReview: async (event: RequestEvent) => {
    const user = requireLogin(event.locals, event.url.pathname);
    const game = await gameOf(event);
    if (!game) return fail(404, { error: m.game_not_found() });
    const own = await db.gameReview.findMany({
      where: { userId: user.id, game: familyOf(game) },
      select: { id: true },
    });
    if (!own.length) return fail(404, { error: m.gone() });
    const ids = own.map(({ id }) => id);
    await db.$transaction([
      db.report.deleteMany({ where: { targetType: 'REVIEW', targetId: { in: ids } } }),
      db.gameReview.deleteMany({ where: { id: { in: ids } } }),
    ]);
    return { success: m.review_deleted() };
  },

  translateReview: async (event: RequestEvent) => {
    const id = String((await event.request.formData()).get('id') ?? '');
    if (!id || !canTranslate()) return fail(400, { error: m.translate_failed() });
    const source = await db.gameReview.findFirst({
      where: { id, status: 'PUBLISHED', contentMd: { not: null } },
      select: { contentMd: true },
    });
    if (!source?.contentMd) return fail(404, { error: m.gone() });
    try {
      const translated = await translateContent(
        { reviewId: id },
        source.contentMd,
        getLocale(),
        translationQuota(event),
      );
      if (translated === null) return fail(429, { error: m.translate_failed() });
      const text = event.locals.user?.allowProfanity ? translated : censor(translated, getLocale());
      return { html: renderMarkdown(text) };
    } catch (cause) {
      log.error('Traduction :', cause);
      return fail(503, { error: m.translate_failed() });
    }
  },

  reportReview: async (event: RequestEvent) => {
    const user = requireLogin(event.locals, event.url.pathname);
    const form = await event.request.formData();
    const id = String(form.get('id') ?? '');
    const reason = reasonSchema.safeParse(form.get('reason'));
    if (!reason.success) return fail(400, { error: m.report_reason_missing() });
    if (!rateLimit(`signalement:${user.id}`, 5, 60_000)) return fail(429, { error: m.too_fast() });
    const exists = await db.gameReview.count({ where: { id, status: 'PUBLISHED' } });
    if (!exists) return fail(404, { error: m.gone() });
    await fileReport(user.id, 'REVIEW', id, reason.data);
    return { success: m.report_sent() };
  },
};
