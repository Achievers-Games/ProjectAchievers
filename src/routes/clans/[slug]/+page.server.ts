import { error, fail, redirect } from '@sveltejs/kit';
import { appearanceTarget } from '#lib/server/appearance';
import { chooseClanArt, chooseClanFrame, clanArt, ownsClan } from '#lib/server/clan-appearance';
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

const signedIn = (locals: App.Locals) => {
  if (!locals.user) error(403, m.clan_owner_only());
  return locals.user;
};

/** L'emblème s'envoie depuis la page de son propre clan, jamais depuis celle d'un autre. */
const chief = async (locals: App.Locals, slug: string) => {
  const user = signedIn(locals);
  if (!(await ownsClan(user.id, slug))) error(403, m.clan_owner_only());
  return user;
};

export const actions: Actions = {
  // La personnalisation, réservée au chef : emblème, cadre, bannière et fond.
  emblem: async ({ request, locals, params }) => {
    const user = await chief(locals, params.slug);
    if (!rateLimit(`clan-image:${user.id}`, IMAGES_PER_HOUR, 3_600_000)) {
      return fail(429, { error: m.too_fast() });
    }
    const file = (await request.formData()).get('image');
    if (!(file instanceof File) || !file.size) return fail(400, { error: m.clan_image_invalid() });
    const result = await setClanImage(user.id, file);
    if ('failure' in result) return fail(400, { error: IMAGE_ERRORS[result.failure]() });
    return { success: result.pending ? m.clan_image_pending() : m.clan_image_saved() };
  },
  emblemRemove: async ({ locals, params }) => {
    if (await removeOwnClanImage((await chief(locals, params.slug)).id))
      return fail(403, { error: m.clan_owner_only() });
    return { success: m.clan_image_saved() };
  },
  clanFrame: async ({ request, locals, params }) => {
    const frame = String((await request.formData()).get('frame') ?? '');
    if (!(await chooseClanFrame(signedIn(locals).id, params.slug, frame)))
      return fail(403, { error: m.frame_unknown() });
    return { success: m.frame_saved() };
  },
  clanArt: async ({ request, locals, params }) => {
    const form = await request.formData();
    const target = appearanceTarget(form.get('cible'));
    const game = String(form.get('game') ?? '');
    if (!(await chooseClanArt(signedIn(locals).id, params.slug, target, game)))
      return fail(403, { error: m.clan_owner_only() });
    return { success: m.clan_look_saved() };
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
