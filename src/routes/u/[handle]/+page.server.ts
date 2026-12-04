import { error, fail } from '@sveltejs/kit';
import { commentLimit } from '#lib/comments';
import { commentActions, loadComments } from '#lib/server/comments';
import { db } from '#lib/server/db';
import { env } from '#lib/server/env';
import { profileCardBanner } from '#lib/server/card-banner';
import { isCardsOpen } from '#lib/server/cards-launch';
import { userProfile } from '#lib/server/queries';
import { siteAchievementCount } from '#lib/server/site-achievements';
import { relationWith } from '#lib/server/social';
import { artNow } from '#lib/server/sync/content';
import { unlockCommentCounts } from '#lib/server/activity';
import { canTranslate } from '#lib/server/translate';
import type { Actions, PageServerLoad } from './$types';
import { m } from '#lib/paraglide/messages';
import {
  appearanceTarget,
  chooseAppearanceGame,
  equipEditionBanner,
  equipProfileFrame,
  equipSeasonBanner,
  setAppearanceMode,
} from '#lib/server/appearance';
import { equipAvatar } from '#lib/server/profile-dressing';
import { grantSiteAchievement } from '#lib/server/site-achievements';
import { equipProfileTitle } from '#lib/server/titles';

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

const field = async (request: Request) => {
  const form = await request.formData();
  return (name: string) => String(form.get(name) ?? '');
};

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

  avatar: async ({ request, locals, params }) => {
    const user = owner(locals, params.handle);
    const result = await equipAvatar(user.id, (await field(request))('avatar'));
    if (!result) return fail(403, { error: m.profile_avatar_unknown() });
    if (result.changed) await grantSiteAchievement(user.id, 'makeover');
    return { success: m.profile_saved() };
  },

  frame: async ({ request, locals, params }) => {
    const user = owner(locals, params.handle);
    if (!(await equipProfileFrame(user.id, (await field(request))('frame'))))
      return fail(403, { error: m.frame_unknown() });
    return { success: m.frame_saved() };
  },

  title: async ({ request, locals, params }) => {
    const user = owner(locals, params.handle);
    if (!(await equipProfileTitle(user.id, (await field(request))('title'))))
      return fail(403, { error: m.title_locked() });
    return { success: m.title_saved() };
  },

  look: async ({ request, locals, params }) => {
    const user = owner(locals, params.handle);
    const get = await field(request);
    if (!(await setAppearanceMode(user.id, appearanceTarget(get('cible')), get('mode'))))
      return fail(400, { error: m.action_failed() });
    return { success: m.background_saved() };
  },

  lookGame: async ({ request, locals, params }) => {
    const user = owner(locals, params.handle);
    const get = await field(request);
    if (!(await chooseAppearanceGame(user.id, appearanceTarget(get('cible')), get('game'))))
      return fail(403, { error: m.showcase_not_owned() });
    return { success: m.background_saved() };
  },

  lookReward: async ({ request, locals, params }) => {
    const user = owner(locals, params.handle);
    if (!(await equipSeasonBanner(user.id, (await field(request))('banner'))))
      return fail(403, { error: m.season_banner_locked() });
    return { success: m.background_saved() };
  },

  /** Retire la carte équipée en bannière : les réglages conservés dessous reprennent. */
  lookCardOff: async ({ locals, params }) => {
    const user = owner(locals, params.handle);
    await equipEditionBanner(user.id, '');
    return { success: m.collection_banner_removed() };
  },
};
