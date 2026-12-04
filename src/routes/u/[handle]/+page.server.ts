import { error, fail } from '@sveltejs/kit';
import { commentLimit } from '#lib/comments';
import { commentActions, loadComments } from '#lib/server/comments';
import { db } from '#lib/server/db';
import { env } from '#lib/server/env';
import { profileCardBanner } from '#lib/server/card-banner';
import { isCardsOpen } from '#lib/server/cards-launch';
import { userProfile } from '#lib/server/queries';
import { grantSiteAchievement, siteAchievementCount } from '#lib/server/site-achievements';
import { relationWith } from '#lib/server/social';
import { artNow } from '#lib/server/sync/content';
import { unlockCommentCounts } from '#lib/server/activity';
import { canTranslate } from '#lib/server/translate';
import type { Actions, PageServerLoad } from './$types';
import { m } from '#lib/paraglide/messages';
import { saveProfileLook, type LookFailure, type LookInput } from '#lib/server/profile-dressing';

export const load: PageServerLoad = async ({ params, locals, depends, url }) => {
  depends('app:sync');
  const profile = await userProfile(params.handle, locals.user?.id ?? null, locals.user?.showAdult);
  if (!profile) error(404, m.profile_not_found());
  // Les jeux qui habillent ce profil et dont la capture n'est pas encore lue : demandée en
  // passant, sans faire attendre la page ; la prochaine visite l'aura.
  const dressing = [profile.showcase[0], profile.banner, profile.background].flatMap((game) =>
    game && 'slug' in game ? [game.slug] : [],
  );
  void artNow([], dressing).catch(() => 0);
  const relationPromise = locals.user ? relationWith(locals.user.id, profile.user.id) : null;
  const [relation, siteAchievements, cardBanner, comments, unlockComments] = await Promise.all([
    relationPromise,
    siteAchievementCount(profile.user.id),
    // Avant l'ouverture des boosters, aucune carte animée ne se montre sur un profil.
    isCardsOpen() ? profileCardBanner(profile.user.id) : null,
    (async () =>
      (await relationPromise) === 'blocked'
        ? null
        : loadComments({ profileId: profile.user.id }, locals.user, commentLimit(url)))(),
    locals.user
      ? unlockCommentCounts(
          locals.user.id,
          profile.user.id,
          profile.recent.map((item) => item.achievement.id),
        )
      : new Map<string, number>(),
  ]);
  return {
    profile,
    relation,
    siteAchievements,
    cardBanner,
    comments,
    unlockComments,
    canTranslate: canTranslate(),
    origin: env().ORIGIN,
  };
};

/** Seul le propriétaire du profil le personnalise, depuis sa propre page. */
function owner(locals: App.Locals, handle: string) {
  if (!locals.user || locals.user.handle !== handle) error(403, m.not_found());
  return locals.user;
}

const LOOK_ERRORS: Record<LookFailure, () => string> = {
  avatar: m.profile_avatar_unknown,
  frame: m.frame_unknown,
  title: m.title_locked,
  reward: m.season_banner_locked,
  game: m.showcase_not_owned,
  mode: m.action_failed,
};
const LOOK_FIELDS = ['avatar', 'frame', 'title', 'banner', 'background'] as const;

export const actions: Actions = {
  ...commentActions(async ({ params, locals }) => {
    const viewerId = locals.user?.id;
    const profile = await db.user.findFirst({
      where: {
        handle: params.handle,
        ...(viewerId
          ? {
              OR: [{ isPublic: true }, { id: viewerId }],
              blocks: { none: { blockedId: viewerId } },
              blockedBy: { none: { blockerId: viewerId } },
            }
          : { isPublic: true }),
      },
      select: { id: true },
    });
    return profile ? { profileId: profile.id } : null;
  }),

  /** La validation du mode personnalisation : tous les changements essayés, en une fois. */
  save: async ({ request, locals, params }) => {
    const user = owner(locals, params.handle);
    const form = await request.formData();
    const input: LookInput = {};
    for (const field of LOOK_FIELDS) {
      const value = form.get(field);
      if (typeof value === 'string') input[field] = value;
    }
    const result = await saveProfileLook(user.id, input);
    if ('failure' in result) return fail(403, { error: LOOK_ERRORS[result.failure]() });
    if (result.avatarChanged) await grantSiteAchievement(user.id, 'makeover');
    return { success: m.customize_saved() };
  },
};
