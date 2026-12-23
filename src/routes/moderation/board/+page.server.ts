import { error } from '@sveltejs/kit';
import type { Board } from '#lib/board';
import { requireModerator } from '#lib/server/moderator';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, fetch, url }) => {
  requireModerator(locals);
  // Par l'API, comme les relectures de la page : les données ont la même forme des deux côtés.
  const response = await fetch('/api/board');
  if (!response.ok) error(response.status);
  return {
    board: (await response.json()) as Board,
    view: url.searchParams.get('vue') === 'retours' ? ('feedback' as const) : ('tasks' as const),
  };
};
