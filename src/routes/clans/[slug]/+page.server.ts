import { error, fail, redirect } from '@sveltejs/kit';
import { clanArt, ownsClan, saveClanLook, type ClanLookInput } from '#lib/server/clan-appearance';
import {
  removeClanImage as removeOwnClanImage,
  setClanImage,
  type ImageFailure,
} from '#lib/server/clan-image';
import { rateLimit } from '#lib/server/rate-limit';
import { clanAchievementBoard } from '#lib/server/site-achievements';
import {
  clanIdBySlug,
  clanPage,
  clearClanDescription,
  flagClanName,
  removeClanImage,
} from '#lib/server/social';
import { m } from '#lib/paraglide/messages';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals, depends }) => {
  depends('app:sync');
  const [clan, clanId, art] = await Promise.all([
    clanPage(params.slug),
    clanIdBySlug(params.slug),
    clanArt(params.slug),
  ]);
  if (!clan || !clanId) error(404, m.gone());
  const handle = locals.user?.handle;
  return {
    clan,
    art,
    // Le rôle du visiteur dans ce clan : ses membres retrouvent de là la page du clan, et son
    // chef la personnalise sur place.
    role: clan.members.find((member) => member.user.handle === handle)?.role ?? null,
    achievements: await clanAchievementBoard(clanId),
    moderator: Boolean(locals.user && locals.user.role !== 'USER'),
  };
};

/** Chaque envoi passe par l'analyse d'image : pas question d'en faire une boucle. */
const IMAGES_PER_HOUR = 10;

const IMAGE_ERRORS: Record<ImageFailure, () => string> = {
  owner_only: m.clan_owner_only,
  image_invalid: m.clan_image_invalid,
  image_too_big: m.clan_image_too_big,
  image_refused: m.clan_image_refused,
};

/** Le clan se personnalise depuis sa propre page, et par son chef seulement. */
const chief = async (locals: App.Locals, slug: string) => {
  const user = locals.user;
  if (!user) error(403, m.clan_owner_only());
  if (!(await ownsClan(user.id, slug))) error(403, m.clan_owner_only());
  return user;
};

export const actions: Actions = {
  /**
   * La validation du mode personnalisation, réservée au chef : l'emblème envoyé ou retiré, puis
   * le cadre, la bannière et le fond essayés, en une fois.
   */
  save: async ({ request, locals, params }) => {
    const user = await chief(locals, params.slug);
    const form = await request.formData();
    const file = form.get('image');
    let pending = false;
    if (file instanceof File && file.size) {
      if (!rateLimit(`clan-image:${user.id}`, IMAGES_PER_HOUR, 3_600_000)) {
        return fail(429, { error: m.too_fast() });
      }
      const result = await setClanImage(user.id, file);
      if ('failure' in result) return fail(400, { error: IMAGE_ERRORS[result.failure]() });
      pending = result.pending;
    } else if (form.get('removeImage') === '1' && (await removeOwnClanImage(user.id))) {
      return fail(403, { error: m.clan_owner_only() });
    }
    const input: ClanLookInput = {};
    for (const field of ['frame', 'banner', 'background'] as const) {
      const value = form.get(field);
      if (typeof value === 'string') input[field] = value;
    }
    const failure = await saveClanLook(user.id, params.slug, input);
    if (failure === 'frame') return fail(403, { error: m.frame_unknown() });
    if (failure) return fail(403, { error: m.clan_owner_only() });
    return { success: pending ? m.clan_image_pending() : m.customize_saved() };
  },

  // Un nom contraire aux règles : le clan en prend un neutre, son chef doit en choisir un autre.
  flagName: async ({ params, locals }) => {
    if (!locals.user || locals.user.role === 'USER') error(404, m.not_found());
    const clanId = await clanIdBySlug(params.slug);
    if (!clanId) error(404, m.gone());
    await flagClanName(clanId);
    redirect(303, '/clans');
  },
  // Un emblème déplacé disparaît ; le chef peut en envoyer un autre.
  removeImage: async ({ params, locals }) => {
    if (!locals.user || locals.user.role === 'USER') error(404, m.not_found());
    await removeClanImage(params.slug);
  },
  // Une présentation déplacée disparaît ; le chef peut en écrire une autre.
  removeDescription: async ({ params, locals }) => {
    if (!locals.user || locals.user.role === 'USER') error(404, m.not_found());
    const clanId = await clanIdBySlug(params.slug);
    if (!clanId) error(404, m.gone());
    await clearClanDescription(clanId);
  },
};
