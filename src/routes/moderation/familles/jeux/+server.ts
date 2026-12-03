import { json } from '@sveltejs/kit';
import { searchFamilyGames } from '#lib/server/moderation/families';
import { requireModerator } from '#lib/server/moderator';
import type { RequestHandler } from './$types';

/** Les jeux à proposer pendant la saisie : tout le catalogue, jeux pour adultes compris. */
export const GET: RequestHandler = async ({ url, locals }) => {
  requireModerator(locals);
  const q = url.searchParams.get('q')?.trim().slice(0, 80);
  if (!q || q.length < 2) return json([]);
  return json(await searchFamilyGames(q));
};
