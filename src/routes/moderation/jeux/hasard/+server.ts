import { json } from '@sveltejs/kit';
import { shelfFromUrl } from '#lib/server/game-list';
import { requireModerator } from '#lib/server/moderator';
import type { RequestHandler } from './$types';

/** Un jeu à finir, tiré au sort dans la bibliothèque du membre avec les filtres de l'étagère. */
export const GET: RequestHandler = async ({ url, locals, setHeaders }) => {
  const user = requireModerator(locals);
  setHeaders({ 'cache-control': 'no-store' });
  const { games } = await shelfFromUrl(url, user, undefined, true);
  return json(games[0] ?? null);
};
