import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';
import { requireLogin } from '#lib/server/auth';
import { commentLimit } from '#lib/comments';
import { serverTiming } from '#lib/server/server-timing';
import { censor } from '#lib/profanity';
import { guideLinks } from '#lib/server/guide-links';
import { guideEdition } from '#lib/server/guide-editions';
import { guideTermNames } from '#lib/server/guide-terms';
import { resolveGuideTerms } from '#lib/guide-term-markup';
import { renderGuide, renderMarkdown } from '#lib/server/markdown';
import {
  achievementExists,
  achievementGuides,
  achievementPage,
  neighbourGuides,
  publicUnlockerCount,
  publishAchievementGuide,
  translationSource,
} from '#lib/server/queries/achievement-page';
import { reportContent } from '#lib/server/moderation/reports';
import { ensureGameTexts, localizeAchievements } from '#lib/server/achievement-texts';
import { logger } from '#lib/logger';
import { rateLimit } from '#lib/server/rate-limit';
import {
  canEditOfficial,
  checkGuideItem,
  deleteGuide,
  editGuide,
  isBuried,
  voteGuide,
} from '#lib/server/guides';
import { canTranslate, translateContent, translationQuota } from '#lib/server/translate';
import { commentActions, loadComments } from '#lib/server/comments';
import { getLocale, isLocale } from '#lib/paraglide/runtime';
import type { Actions, PageServerLoad } from './$types';
import { m } from '#lib/paraglide/messages';

const log = logger('Traduction');

/** Les visiteurs ont le filtre : seul un membre peut choisir de le retirer. */
const forViewer = (user: App.Locals['user']) => (text: string, locale: string | null) =>
  user?.allowProfanity ? text : censor(text, locale);

export const load: PageServerLoad = async ({ params, locals, url, depends, setHeaders }) => {
  const { mark, headers } = serverTiming();
  depends('app:sync');
  const viewerId = locals.user?.id;
  const clean = forViewer(locals.user);
  const revealed = url.searchParams.has('caches');
  const achievement = await achievementPage(params.id, viewerId);
  if (!achievement || (achievement.game.adultOnly && !locals.user?.showAdult)) {
    error(404, m.achievement_not_found());
  }

  mark('achievement_query');
  const locale = getLocale();
  await ensureGameTexts(achievement.game, locale);
  const [text = achievement] = await localizeAchievements([achievement], locale);
  mark('achievement_texts');

  /** Traduit d'office ce qui vient d'une autre langue : les textes anciens gardent le bouton seul. */
  const translation = (
    item: {
      locale: string | null;
      authorId: string;
      curatedKey: string | null;
      translations: { contentMd: string }[];
    },
    render: (text: string, locale: string) => string = renderMarkdown,
  ) => {
    const foreign =
      item.curatedKey === null &&
      canTranslate() &&
      Boolean(item.locale) &&
      item.locale !== locale &&
      item.authorId !== viewerId;
    const cached = foreign ? item.translations[0]?.contentMd : undefined;
    // La traduction déjà faite est servie à tous ; seul un membre en demande une d'office : les
    // robots qui exécutent le JS épuisaient le quota de traduction.
    const autoTranslate = foreign && Boolean(viewerId);
    return { autoTranslate, translatedHtml: cached ? render(clean(cached, locale), locale) : null };
  };

  const [guides, comments, unlockers] = await Promise.all([
    achievementGuides(params.id, locale, viewerId),
    loadComments({ achievementId: params.id }, locals.user, commentLimit(url)),
    publicUnlockerCount(params.id),
  ]);

  // La chaîne de liens relie les succès qui ont un guide : les autres pages s'en passent.
  const neighbours = guides.length
    ? await localizeAchievements(await neighbourGuides(achievement), locale)
    : [];

  mark('achievement_related');
  const unlock = achievement.unlocks?.[0]?.unlockedAt ?? null;
  const secret = achievement.hidden && !unlock;
  const masked = secret && !revealed;
  // Un guide officiel mène aux autres succès qu'il nomme, pas à la page déjà ouverte.
  const editions = (masked ? [] : guides).map((source) => ({
    source,
    guide: guideEdition(source, locale),
  }));
  const officialLocales = new Set(
    editions.flatMap(({ guide }) =>
      guide.curatedKey !== null ? [isLocale(guide.locale) ? guide.locale : locale] : [],
    ),
  );
  const links = new Map(
    await Promise.all(
      [...officialLocales].map(
        async (language) =>
          [language, await guideLinks(achievement.game, language, achievement.id)] as const,
      ),
    ),
  );
  const renderWith =
    (guide: { curatedKey: string | null; contentMd: string }) =>
    (text: string, textLocale: string | null) => {
      const shown = resolveGuideTerms(text, guideTermNames(guide.curatedKey, textLocale));
      const html = renderGuide(shown);
      const link = links.get(isLocale(textLocale) ? textLocale : locale);
      if (!link || guide.curatedKey === null) return html;
      // Le plus souvent, le texte affiché est celui d'origine : un seul rendu suffit.
      const original = resolveGuideTerms(guide.contentMd);
      return link(html, original === shown ? html : renderGuide(original));
    };

  setHeaders(headers());
  return {
    secret,
    revealed,
    achievement: {
      id: achievement.id,
      name: masked ? m.achievement_hidden() : text.name,
      description: masked ? m.achievement_hidden_text() : text.description,
      iconUrl: masked ? null : achievement.iconUrl,
      trophyType: achievement.trophyType,
      globalRarity: achievement.globalRarity,
      missable: achievement.missable,
      game: { name: achievement.game.name, slug: achievement.game.slug },
    },
    unlockedAt: unlock,
    unlockers,
    neighbours: neighbours.map(({ id, name }) => ({ id, name })),
    canTranslate: canTranslate(),
    canWriteGuide: canWriteGuide(locals.user),
    // Un guide dévoile le succès : il reste caché tant que le succès l'est.
    masked,
    guides: editions.map(({ guide, source }) => ({
      id: guide.id,
      html: renderWith(guide)(clean(guide.contentMd, guide.locale), guide.locale),
      locale: guide.locale,
      ...translation(guide, renderWith(guide)),
      official: guide.curatedKey !== null,
      checked: guide.checks?.map((check) => check.item) ?? [],
      score: guide.score,
      // Trop mal noté : replié derrière « voir les guides masqués », jamais supprimé.
      buried: isBuried(guide),
      author: guide.author,
      createdAt: guide.createdAt,
      mine: guide.authorId === viewerId,
      myVote: guide.votes?.[0]?.value ?? 0,
      // Le texte brut d'un guide officiel, pour qu'un modérateur le reprenne sur place.
      source: guide.curatedKey !== null && canEditOfficial(locals.user) ? source.contentMd : null,
    })),
    comments,
  };
};

const body = (max: number) =>
  z
    .string()
    .trim()
    .min(3, { error: () => m.too_short() })
    .max(max);

const reportSchema = z.object({
  targetType: z.enum(['GUIDE', 'COMMENT']),
  targetId: z.string().min(1),
  reason: z.string().trim().min(3).max(500),
});

const translateSchema = z.object({
  targetType: z.enum(['GUIDE', 'COMMENT']),
  targetId: z.string().min(1),
});

const requireUser = (locals: App.Locals, url: URL) => requireLogin(locals, url.pathname);

const tooFast = (userId: string, action = 'publication') =>
  !rateLimit(`${action}:${userId}`, 5, 60_000);

/** Tout joueur connecté écrit son guide : les votes trient, la modération tranche le reste. */
const canWriteGuide = (user: App.Locals['user']) => Boolean(user);

const checkSchema = z.object({
  guideId: z.string().min(1),
  item: z.coerce.number().int().min(0).max(1_000),
  checked: z.literal('1').optional(),
});

export const actions: Actions = {
  // La discussion du succès : commenter, réagir, supprimer, traduire et signaler un commentaire.
  ...commentActions(async ({ params }) =>
    params.id && (await achievementExists(params.id)) ? { achievementId: params.id } : null,
  ),

  guide: async ({ request, params, locals, url }) => {
    const user = requireUser(locals, url);
    const form = await request.formData();
    const content = body(20_000).safeParse(form.get('content'));
    if (!content.success) return fail(400, { error: content.error.issues[0]?.message });
    if (tooFast(user.id)) return fail(429, { error: m.too_fast() });
    if (!(await publishAchievementGuide(params.id, user.id, content.data, getLocale()))) {
      return fail(404, { error: m.gone() });
    }
    return { success: m.guide_published() };
  },

  vote: async ({ request, locals, url }) => {
    const user = requireUser(locals, url);
    const form = await request.formData();
    const guideId = String(form.get('guideId'));
    const value = Number(form.get('value')) > 0 ? 1 : -1;
    if (!(await voteGuide(guideId, user.id, value))) return fail(404, { error: m.gone() });
  },

  check: async ({ request, locals, url }) => {
    const user = requireUser(locals, url);
    const parsed = checkSchema.safeParse(Object.fromEntries(await request.formData()));
    if (!parsed.success) return fail(400, { error: m.action_failed() });
    const { guideId, item, checked } = parsed.data;
    if (!(await checkGuideItem(guideId, user.id, item, Boolean(checked)))) {
      return fail(404, { error: m.gone() });
    }
  },

  /** Un modérateur corrige un guide officiel sur place ; l'import du dépôt garde sa version. */
  editGuide: async ({ request, locals, url }) => {
    const user = requireUser(locals, url);
    if (!canEditOfficial(user)) return fail(404, { error: m.gone() });
    const form = await request.formData();
    const content = body(20_000).safeParse(form.get('content'));
    if (!content.success) return fail(400, { error: content.error.issues[0]?.message });
    if (!(await editGuide(String(form.get('id')), user, { contentMd: content.data }))) {
      return fail(404, { error: m.gone() });
    }
    return { success: m.guide_updated() };
  },

  deleteGuide: async ({ request, locals, url }) => {
    const user = requireUser(locals, url);
    const id = String((await request.formData()).get('id'));
    await deleteGuide(id, user.id);
    return { success: m.guide_deleted() };
  },

  translate: async ({ request, params, locals, getClientAddress }) => {
    const parsed = translateSchema.safeParse(Object.fromEntries(await request.formData()));
    if (!parsed.success || !canTranslate()) return fail(400, { error: m.translate_failed() });

    const { targetType, targetId } = parsed.data;
    const source = await translationSource(params.id, targetType, targetId, locals.user?.showAdult);
    if (!source) return fail(404, { error: m.gone() });
    if (source.official) return fail(400, { error: m.translate_failed() });

    const target = targetType === 'GUIDE' ? { guideId: targetId } : { commentId: targetId };
    try {
      const translated = await translateContent(
        target,
        source.contentMd,
        getLocale(),
        translationQuota({ locals, getClientAddress }),
      );
      if (translated === null) return fail(429, { error: m.translate_failed() });
      const text = forViewer(locals.user)(translated, getLocale());
      return { html: targetType === 'GUIDE' ? renderGuide(text) : renderMarkdown(text) };
    } catch (cause) {
      log.error('Traduction :', cause);
      return fail(503, { error: m.translate_failed() });
    }
  },

  report: async ({ request, locals, url }) => {
    const user = requireUser(locals, url);
    const parsed = reportSchema.safeParse(Object.fromEntries(await request.formData()));
    if (!parsed.success) return fail(400, { error: m.report_reason_missing() });
    if (tooFast(user.id, 'signalement')) return fail(429, { error: m.too_fast() });

    const { targetType, targetId, reason } = parsed.data;
    if (!(await reportContent(user.id, targetType, targetId, reason))) {
      return fail(404, { error: m.gone() });
    }
    return { success: m.report_sent() };
  },
};
