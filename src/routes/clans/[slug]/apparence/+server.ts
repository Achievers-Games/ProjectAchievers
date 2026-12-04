import { error, json } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages';
import { clanDressing } from '#lib/server/clan-appearance';
import type { RequestHandler } from './$types';

/** Le contenu d'un panneau de personnalisation du clan, réservé à son chef. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
  const value = url.searchParams.get('panneau');
  const panel = value === 'embleme' || value === 'banniere' || value === 'fond' ? value : null;
  if (!locals.user || !panel) error(404, m.not_found());
  const q = url.searchParams.get('q')?.trim().slice(0, 80) || '';
  const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
  const dressing = await clanDressing(locals.user.id, params.slug, panel, { q, page });
  if (!dressing) error(404, m.not_found());
  return json(dressing);
};
