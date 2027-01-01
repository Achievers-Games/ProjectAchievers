import { json } from '@sveltejs/kit';
import { shelfFromUrl } from '#lib/server/game-list';
import { requireModerator } from '#lib/server/moderator';
import type { RequestHandler } from './$types';

/** La suite de l'étagère, chargée au défilement. */
export const GET: RequestHandler = async ({ url, locals }) => {
  const { games } = await shelfFromUrl(url, requireModerator(locals));
  return json(games);
};
