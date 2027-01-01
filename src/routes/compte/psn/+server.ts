import { error, json } from '@sveltejs/kit';
import { searchPsnForLinking } from '#lib/server/psn-search';
import type { RequestHandler } from './$types';

/** Les comptes PSN à proposer pendant la saisie de l'identifiant. */
export const GET: RequestHandler = async ({ url, locals, setHeaders }) => {
  if (!locals.user) error(401);
  setHeaders({ 'cache-control': 'private, no-store' });
  return json(await searchPsnForLinking(locals.user.id, url.searchParams.get('q') ?? ''));
};
