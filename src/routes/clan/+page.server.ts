import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { requireLogin } from '#lib/server/auth';
import { clanArt } from '#lib/server/clan-appearance';
import { db } from '#lib/server/db';
import { rateLimit } from '#lib/server/rate-limit';
import { grantSiteAchievement } from '#lib/server/site-achievements';
import {
  acceptClanInvite,
  acceptClanRequest,
  cancelClanInvite,
  cancelClanRequest,
  clanRequests,
  createClan,
  declineClanInvite,
  declineClanRequest,
  describeClan,
  friendsOverview,
  markInvitesSeen,
  inviteToClan,
  kickFromClan,
  leaveClan,
  myClan,
  renameClan,
  sentClanRequests,
  setClanRole,
  type SocialFailure,
} from '#lib/server/social';
import { m } from '#lib/paraglide/messages';
import { getLocale } from '#lib/paraglide/runtime';
import { isProfane } from '#lib/profanity';
import type { Actions, PageServerLoad } from './$types';

const INVITES_PER_HOUR = 30;
/** Renommer change l'adresse du clan : quelques essais par heure suffisent. */
const RENAMES_PER_HOUR = 5;
const DESCRIPTIONS_PER_HOUR = 20;
const DESCRIPTION_MAX = 280;

const requireUser = (locals: App.Locals) => requireLogin(locals, '/clan');

const ERRORS: Partial<Record<SocialFailure, () => string>> = {
  name_taken: m.clan_name_taken,
  in_clan: m.clan_already,
  clan_full: m.clan_full,
  owner_only: m.clan_owner_only,
  officer_only: m.clan_officer_only,
  self: m.gone,
  not_friends: m.chat_not_friends,
};

const failed = (failure: SocialFailure) => fail(409, { error: (ERRORS[failure] ?? m.gone)() });

const clanName = z
  .string()
  .trim()
  .min(3, { error: () => m.too_short() })
  .max(32)
  .regex(/^[^\p{C}]+$/u, { error: () => m.profile_name_invalid() })
  .refine((name) => !isProfane(name, getLocale()), { error: () => m.name_profane() });

/** Quelques lignes, retours à la ligne permis ; vide, la présentation disparaît. */
const clanDescription = z
  .string()
  .trim()
  .max(DESCRIPTION_MAX, { error: () => m.clan_description_too_long({ max: DESCRIPTION_MAX }) })
  // Aucun caractère de contrôle, sauf le retour à la ligne.
  .refine((text) => !/[^\P{C}\n]/u.test(text), { error: () => m.profile_name_invalid() })
  .refine((text) => !isProfane(text, getLocale()), { error: () => m.clan_description_profane() });

const field = async (request: Request, name: string) =>
  String((await request.formData()).get(name) ?? '');

export const load: PageServerLoad = async ({ locals }) => {
  const user = requireUser(locals);
  await markInvitesSeen(user.id, 'clans');
  const [{ membership, invites }, { friends }] = await Promise.all([
    myClan(user.id),
    friendsOverview(user.id),
  ]);
  const members = new Set(membership?.clan.members.map((member) => member.user.id));
  const clan = membership?.clan;
  const manages = membership ? membership.role !== 'MEMBER' : false;
  // Les amis déjà invités gardent leur place dans la liste, avec de quoi retirer l'invitation.
  const invited =
    clan && manages
      ? await db.clanInvite.findMany({ where: { clanId: clan.id }, select: { userId: true } })
      : [];
  return {
    // La bannière du clan habille l'en-tête, comme sur sa page publique.
    banner: clan ? (await clanArt(clan.slug)).banner : null,
    // Ses membres voient l'emblème même quand il attend la modération.
    emblem: clan?.imageAt ? `/clans/${clan.slug}/image?v=${clan.imageAt.getTime()}` : null,
    membership,
    invites,
    requests: manages ? await clanRequests(user.id) : [],
    invitable: manages ? friends.filter((friend) => !members.has(friend.id)) : [],
    invited: invited.map((row) => row.userId),
    // Sans clan, le joueur suit les demandes qu'il a envoyées.
    sent: membership ? [] : await sentClanRequests(user.id),
  };
};

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const user = requireUser(locals);
    const name = clanName.safeParse(await field(request, 'name'));
    if (!name.success) return fail(400, { error: name.error.issues[0]?.message });
    const failure = await createClan(user.id, name.data);
    return failure ? failed(failure) : { success: m.clan_created() };
  },
  rename: async ({ request, locals }) => {
    const user = requireUser(locals);
    if (!rateLimit(`clan-rename:${user.id}`, RENAMES_PER_HOUR, 3_600_000)) {
      return fail(429, { error: m.too_fast() });
    }
    const name = clanName.safeParse(await field(request, 'name'));
    if (!name.success) return fail(400, { error: name.error.issues[0]?.message });
    const failure = await renameClan(user.id, name.data);
    return failure ? failed(failure) : { success: m.clan_renamed() };
  },
  describe: async ({ request, locals }) => {
    const user = requireUser(locals);
    if (!rateLimit(`clan-describe:${user.id}`, DESCRIPTIONS_PER_HOUR, 3_600_000)) {
      return fail(429, { error: m.too_fast() });
    }
    const text = clanDescription.safeParse(
      (await field(request, 'description')).replace(/\r\n?/g, '\n'),
    );
    if (!text.success) return fail(400, { error: text.error.issues[0]?.message });
    const failure = await describeClan(user.id, text.data);
    return failure ? failed(failure) : { success: m.clan_description_saved() };
  },
  invite: async ({ request, locals }) => {
    const user = requireUser(locals);
    if (!rateLimit(`clan:${user.id}`, INVITES_PER_HOUR, 3_600_000)) {
      return fail(429, { error: m.too_fast() });
    }
    const result = await inviteToClan(user.id, await field(request, 'id'));
    if (result === 'joined') return { success: m.clan_invite_joined() };
    return result ? failed(result) : { success: m.clan_invited() };
  },
  cancelInvite: async ({ request, locals }) => {
    const failure = await cancelClanInvite(requireUser(locals).id, await field(request, 'id'));
    return failure ? failed(failure) : { success: m.clan_invite_cancelled() };
  },
  accept: async ({ request, locals }) => {
    const user = requireUser(locals);
    const failure = await acceptClanInvite(user.id, await field(request, 'id'));
    if (failure) return failed(failure);
    await markInvitesSeen(user.id, 'clans');
    return { success: m.clan_welcome() };
  },
  decline: async ({ request, locals }) => {
    await declineClanInvite(requireUser(locals).id, await field(request, 'id'));
    return { success: m.clan_invite_declined() };
  },
  cancelRequest: async ({ request, locals }) => {
    await cancelClanRequest(requireUser(locals).id, await field(request, 'id'));
    return { success: m.clan_request_cancelled() };
  },
  leave: async ({ locals }) => {
    const user = requireUser(locals);
    const member = await db.clanMember.count({ where: { userId: user.id } });
    await leaveClan(user.id);
    if (member) await grantSiteAchievement(user.id, 'deserter');
  },
  kick: async ({ request, locals }) => {
    const failure = await kickFromClan(requireUser(locals).id, await field(request, 'id'));
    if (failure) return failed(failure);
  },
  promote: async ({ request, locals }) => {
    const failure = await setClanRole(
      requireUser(locals).id,
      await field(request, 'id'),
      'OFFICER',
    );
    if (failure) return failed(failure);
  },
  demote: async ({ request, locals }) => {
    const failure = await setClanRole(requireUser(locals).id, await field(request, 'id'), 'MEMBER');
    if (failure) return failed(failure);
  },
  acceptRequest: async ({ request, locals }) => {
    const user = requireUser(locals);
    if (!rateLimit(`clan-request:${user.id}`, INVITES_PER_HOUR, 3_600_000)) {
      return fail(429, { error: m.too_fast() });
    }
    const failure = await acceptClanRequest(user.id, await field(request, 'id'));
    if (failure) return failed(failure);
  },
  declineRequest: async ({ request, locals }) => {
    const failure = await declineClanRequest(requireUser(locals).id, await field(request, 'id'));
    if (failure) return failed(failure);
  },
  discussion: async ({ locals }) => {
    const { membership } = await myClan(requireUser(locals).id);
    if (membership?.clan.conversation) {
      redirect(303, `/messages/${membership.clan.conversation.id}`);
    }
  },
};
