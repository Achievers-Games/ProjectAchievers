import { error, json } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages';
import { profileDressing, profilePanel } from '#lib/server/profile-dressing';
import type { RequestHandler } from './$types';

/** Le contenu d'un panneau de personnalisation, lu à son ouverture, page après page. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
  const panel = profilePanel(url.searchParams.get('panneau'));
  if (!locals.user || locals.user.handle !== params.handle || !panel) error(404, m.not_found());
  const q = url.searchParams.get('q')?.trim().slice(0, 80) || '';
  const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
  return json(await profileDressing(locals.user.id, panel, { q, page }));
};
