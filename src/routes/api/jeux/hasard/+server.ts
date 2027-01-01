import { json } from '@sveltejs/kit';
import { gamesFromUrl } from '#lib/server/game-list';
import type { RequestHandler } from './$types';

/** Un jeu à finir, tiré au sort dans la bibliothèque du membre avec les filtres de la page Jeux. */
export const GET: RequestHandler = async ({ url, locals, setHeaders }) => {
  setHeaders({ 'cache-control': 'no-store' });
  const { games } = await gamesFromUrl(url, locals.user, undefined, true);
  return json(games[0] ?? null);
};
