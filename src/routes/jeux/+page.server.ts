import { fail } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages';
import { requireCards } from '#lib/server/cards-launch';
import { chooseCover } from '#lib/server/game-covers';
import { unlinkedPlatforms } from '#lib/server/accounts';
import { gamesFromUrl } from '#lib/server/game-list';
import { serverTiming } from '#lib/server/server-timing';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals, depends, setHeaders }) => {
  depends('app:sync');
  const timing = serverTiming();
  const [list, unlinked] = await Promise.all([
    gamesFromUrl(url, locals.user, timing.record),
    locals.user ? unlinkedPlatforms(locals.user.id) : [],
  ]);
  timing.mark('games_load');
  setHeaders(timing.headers());
  return { ...list, unlinked };
};

export const actions: Actions = {
  /** L'image d'un booster à montrer sur la boîte et la carte du jeu. */
  image: async ({ locals, request }) => {
    const user = requireCards(locals, '/jeux');
    const editionId = (await request.formData()).get('editionId');
    if (typeof editionId !== 'string' || !(await chooseCover(user.id, editionId)))
      return fail(400, { error: m.action_failed() });
    return { success: true };
  },
};
