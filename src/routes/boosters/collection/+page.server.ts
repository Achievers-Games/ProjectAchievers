import { fail } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages';
import { equipEditionBanner } from '#lib/server/appearance';
import { collectionSlots } from '#lib/server/card-collection';
import { requireCards } from '#lib/server/cards-launch';
import { db } from '#lib/server/db';
import { chooseCover } from '#lib/server/game-covers';
import type { Actions, PageServerLoad } from './$types';

const requireUser = (locals: App.Locals) => requireCards(locals, '/boosters/collection');

/** La collection reste privée : chacun ne voit que ses propres cartes. */
export const load: PageServerLoad = async ({ locals, depends }) => {
  depends('app:sync');
  const user = requireUser(locals);
  const [slots, profile] = await Promise.all([
    collectionSlots(user.id),
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { bannerEditionId: true } }),
  ]);
  return { slots, bannerEditionId: profile.bannerEditionId };
};

export const actions: Actions = {
  banner: async ({ locals, request }) => {
    const user = requireUser(locals);
    const editionId = (await request.formData()).get('editionId');
    if (typeof editionId !== 'string') return fail(400, { error: m.action_failed() });
    if (!(await equipEditionBanner(user.id, editionId))) {
      return fail(403, { error: m.collection_banner_ineligible() });
    }
    return { success: editionId ? m.collection_banner_equipped() : m.collection_banner_removed() };
  },
  /** L'image de cette carte sur la boîte du jeu. */
  image: async ({ locals, request }) => {
    const user = requireUser(locals);
    const editionId = (await request.formData()).get('editionId');
    if (typeof editionId !== 'string' || !(await chooseCover(user.id, editionId)))
      return fail(400, { error: m.action_failed() });
    return { success: m.box_image_set() };
  },
};
