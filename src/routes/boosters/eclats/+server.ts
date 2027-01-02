import { json } from '@sveltejs/kit';
import { requireCards } from '#lib/server/cards-launch';
import { recentShards } from '#lib/server/shards';
import type { RequestHandler } from './$types';

/** Les derniers gains du joueur, lus quand il ouvre son solde en haut de la page. */
export const GET: RequestHandler = async ({ locals }) => {
  const user = requireCards(locals, '/boosters');
  const moves = await recentShards(user.id, 12);
  return json(moves.filter((move) => move.shards > 0).slice(0, 3));
};
