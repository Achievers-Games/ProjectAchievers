import { fail } from '@sveltejs/kit';
import { requireLogin } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { rateLimit } from '#lib/server/rate-limit';
import {
  cancelClanRequest,
  clanBoard,
  markInvitesSeen,
  requestToJoinClan,
  type SocialFailure,
} from '#lib/server/social';
import { m } from '#lib/paraglide/messages';
import type { Actions, PageServerLoad } from './$types';

const REQUESTS_PER_HOUR = 10;

const ERRORS: Partial<Record<SocialFailure, () => string>> = {
  in_clan: m.clan_already,
  clan_full: m.clan_full,
  not_found: m.gone,
};

export const load: PageServerLoad = async ({ locals, depends }) => {
  depends('app:sync');
  const userId = locals.user?.id ?? null;
  const [{ clans, mine }, requested, invited] = await Promise.all([
    clanBoard(userId),
    userId ? db.clanRequest.findMany({ where: { userId }, select: { clanId: true } }) : [],
    userId ? db.clanInvite.findMany({ where: { userId }, select: { clanId: true } }) : [],
  ]);
  return {
    clans,
    myClan: mine,
    requested: requested.map((row) => row.clanId),
    invited: invited.map((row) => row.clanId),
  };
};

export const actions: Actions = {
  request: async ({ request, locals }) => {
    const user = requireLogin(locals, '/clans');
    if (!rateLimit(`clan-request-send:${user.id}`, REQUESTS_PER_HOUR, 3_600_000)) {
      return fail(429, { error: m.too_fast() });
    }
    const clanId = String((await request.formData()).get('id') ?? '');
    // Une invitation du clan attend : la demande la vaut, le joueur entre aussitôt.
    const invited = await db.clanInvite.count({ where: { clanId, userId: user.id } });
    const failure = await requestToJoinClan(user.id, clanId);
    if (failure) return fail(409, { error: (ERRORS[failure] ?? m.gone)() });
    if (invited) await markInvitesSeen(user.id, 'clans');
    return { success: invited ? m.clan_welcome() : m.clan_request_sent() };
  },
  cancelRequest: async ({ request, locals }) => {
    const user = requireLogin(locals, '/clans');
    await cancelClanRequest(user.id, String((await request.formData()).get('id') ?? ''));
    return { success: m.clan_request_cancelled() };
  },
};
