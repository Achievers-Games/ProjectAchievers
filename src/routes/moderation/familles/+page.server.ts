import { fail } from '@sveltejs/kit';
import {
  confirmFamily,
  familyPage,
  joinGames,
  separateGame,
} from '#lib/server/moderation/families';
import { requireModerator } from '#lib/server/moderator';
import { m } from '#lib/paraglide/messages';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  requireModerator(locals);
  const validated = url.searchParams.get('vue') === 'validees';
  const search = url.searchParams.get('q')?.trim().slice(0, 80) ?? '';
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
  return { validated, search, page, ...(await familyPage(validated, search, page)) };
};

const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

export const actions: Actions = {
  /** La famille est juste : la synchronisation n'y touchera plus. */
  confirm: async ({ request, locals }) => {
    requireModerator(locals);
    const familyKey = field(await request.formData(), 'family');
    if (familyKey) await confirmFamily(familyKey);
  },

  separate: async ({ request, locals }) => {
    requireModerator(locals);
    await separateGame(field(await request.formData(), 'id'));
  },

  /** Range un jeu dans une famille existante, ou réunit deux jeux encore seuls. */
  join: async ({ request, locals }) => {
    requireModerator(locals);
    const form = await request.formData();
    if (!(await joinGames(field(form, 'first'), field(form, 'second'))))
      return fail(404, { error: m.mod_game_missing() });
  },
};
