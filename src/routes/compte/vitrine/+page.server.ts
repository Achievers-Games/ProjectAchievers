import { fail } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages';
import { requireLogin } from '#lib/server/auth';
import { MAX_SHOWCASE } from '#lib/server/queries/shared';
import {
  showcaseSettings,
  setShowcaseMode,
  addShowcaseGame,
  removeShowcaseGames,
  moveShowcaseGame,
} from '#lib/server/showcase';
import type { Actions, PageServerLoad } from './$types';

const requireUser = (locals: App.Locals) => requireLogin(locals, '/compte/vitrine');

export const load: PageServerLoad = async ({ locals, url, depends }) => {
  depends('app:sync');
  const user = requireUser(locals);
  const q = url.searchParams.get('q')?.trim().toLowerCase().slice(0, 80) || '';

  return { q, ...(await showcaseSettings(user.id, q)) };
};

export const actions: Actions = {
  mode: async ({ request, locals }) => {
    const user = requireUser(locals);
    await setShowcaseMode(user.id, (await request.formData()).get('mode') === 'custom');
  },

  add: async ({ request, locals }) => {
    const user = requireUser(locals);
    const slug = String((await request.formData()).get('slug'));

    const failure = await addShowcaseGame(user.id, slug);
    if (failure === 'not_owned') return fail(403, { error: m.showcase_not_owned() });
    if (failure === 'full') return fail(409, { error: m.showcase_full({ max: MAX_SHOWCASE }) });
  },

  remove: async ({ request, locals }) => {
    const user = requireUser(locals);
    const form = await request.formData();
    const slugs = form.getAll('slug').map(String);
    await removeShowcaseGames(user.id, slugs);
  },

  move: async ({ request, locals }) => {
    const user = requireUser(locals);
    const form = await request.formData();
    const slugs = form.getAll('slug').map(String);
    await moveShowcaseGame(user.id, slugs, form.get('direction') === 'up' ? 'up' : 'down');
  },
};
