import { error, redirect } from '@sveltejs/kit';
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
  const [clan, clanId] = await Promise.all([clanPage(params.slug), clanIdBySlug(params.slug)]);
  if (!clan || !clanId) error(404, m.gone());
  const handle = locals.user?.handle;
  return {
    clan,
    // Le rôle du visiteur dans ce clan : ses membres retrouvent de là la page du clan.
    role: clan.members.find((member) => member.user.handle === handle)?.role ?? null,
    achievements: await clanAchievementBoard(clanId),
    moderator: Boolean(locals.user && locals.user.role !== 'USER'),
  };
};

export const actions: Actions = {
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
