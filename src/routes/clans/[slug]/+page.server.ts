import { error, fail, redirect } from '@sveltejs/kit';
import { clanArt, ownsClan, saveClanLook, type ClanLookInput } from '#lib/server/clan-appearance';
import {
  removeClanImage as removeOwnClanImage,
  setClanImage,
  type ImageFailure,
} from '#lib/server/clan-image';
import { requireLogin } from '#lib/server/auth';
import { rateLimit } from '#lib/server/rate-limit';
import { clanAchievementBoard } from '#lib/server/site-achievements';
import {
  acceptClanInvite,
  cancelClanRequest,
  clanIdBySlug,
  clanPage,
  clanStanding,
  clearClanDescription,
  declineClanInvite,
  flagClanName,
  markInvitesSeen,
  removeClanImage,
  requestToJoinClan,
  type SocialFailure,
} from '#lib/server/social';
import { db } from '#lib/server/db';
import { m } from '#lib/paraglide/messages';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals, depends }) => {
  depends('app:sync');
  const [clan, clanId, art] = await Promise.all([
    clanPage(params.slug),
    clanIdBySlug(params.slug),
    clanArt(params.slug),
  ]);
  if (!clan || !clanId) error(404, m.gone());
  const user = locals.user;
  const standing = user ? await clanStanding(user.id, clanId) : null;
  // Le rôle du visiteur dans ce clan : ses membres retrouvent de là la page du clan, et son chef
  // la personnalise sur place. Un membre au profil privé n'est pas dans la liste publique.
  const role =
    user && standing?.member
      ? ((await db.clanMember.findUnique({ where: { userId: user.id }, select: { role: true } }))
          ?.role ?? null)
      : null;
  // Venu d'une invitation : la page la montre, la cloche n'a plus à la signaler.
  if (user && standing?.invited) await markInvitesSeen(user.id, 'clans');
  return {
    clan,
    art,
    role,
    standing,
    // Le chef et les officiers voient d'ici les demandes qui attendent leur réponse.
    requests: role && role !== 'MEMBER' ? await db.clanRequest.count({ where: { clanId } }) : 0,
    achievements: await clanAchievementBoard(clanId),
    moderator: Boolean(locals.user && locals.user.role !== 'USER'),
  };
};

/** Chaque envoi passe par l'analyse d'image : pas question d'en faire une boucle. */
const IMAGES_PER_HOUR = 10;

const IMAGE_ERRORS: Record<ImageFailure, () => string> = {
  owner_only: m.clan_owner_only,
  image_invalid: m.clan_image_invalid,
  image_too_big: m.clan_image_too_big,
  image_refused: m.clan_image_refused,
};

/** Le clan se personnalise depuis sa propre page, et par son chef seulement. */
const chief = async (locals: App.Locals, slug: string) => {
  const user = locals.user;
  if (!user) error(403, m.clan_owner_only());
  if (!(await ownsClan(user.id, slug))) error(403, m.clan_owner_only());
  return user;
};

const JOIN_ERRORS: Partial<Record<SocialFailure, () => string>> = {
  in_clan: m.clan_already,
  clan_full: m.clan_full,
  blocked: m.gone,
  not_found: m.gone,
};

/** Rejoindre, refuser ou demander : le visiteur connecté, face au clan de cette page. */
const visitor = async (locals: App.Locals, slug: string) => {
  const user = requireLogin(locals, `/clans/${slug}`);
  const clanId = await clanIdBySlug(slug);
  if (!clanId) error(404, m.gone());
  return { user, clanId };
};

/** Les demandes d'un joueur : de quoi changer d'avis, pas de quoi harceler un clan. */
const REQUESTS_PER_HOUR = 10;

export const actions: Actions = {
  /** Accepte l'invitation du clan ; sans invitation, il faut demander. */
  join: async ({ locals, params }) => {
    const { user, clanId } = await visitor(locals, params.slug);
    const failure = await acceptClanInvite(user.id, clanId);
    if (failure) return fail(409, { error: (JOIN_ERRORS[failure] ?? m.gone)() });
    await markInvitesSeen(user.id, 'clans');
    return { success: m.clan_welcome() };
  },
  decline: async ({ locals, params }) => {
    const { user, clanId } = await visitor(locals, params.slug);
    await declineClanInvite(user.id, clanId);
    return { success: m.clan_invite_declined() };
  },
  request: async ({ locals, params }) => {
    const { user, clanId } = await visitor(locals, params.slug);
    if (!rateLimit(`clan-request-send:${user.id}`, REQUESTS_PER_HOUR, 3_600_000)) {
      return fail(429, { error: m.too_fast() });
    }
    const invited = await db.clanInvite.count({ where: { clanId, userId: user.id } });
    const failure = await requestToJoinClan(user.id, clanId);
    if (failure) return fail(409, { error: (JOIN_ERRORS[failure] ?? m.gone)() });
    if (invited) await markInvitesSeen(user.id, 'clans');
    return { success: invited ? m.clan_welcome() : m.clan_request_sent() };
  },
  cancelRequest: async ({ locals, params }) => {
    const { user, clanId } = await visitor(locals, params.slug);
    await cancelClanRequest(user.id, clanId);
    return { success: m.clan_request_cancelled() };
  },

  /**
   * La validation du mode personnalisation, réservée au chef : l'emblème envoyé ou retiré, puis
   * le cadre, la bannière et le fond essayés, en une fois.
   */
  save: async ({ request, locals, params }) => {
    const user = await chief(locals, params.slug);
    const form = await request.formData();
    const file = form.get('image');
    let pending = false;
    if (file instanceof File && file.size) {
      if (!rateLimit(`clan-image:${user.id}`, IMAGES_PER_HOUR, 3_600_000)) {
        return fail(429, { error: m.too_fast() });
      }
      const result = await setClanImage(user.id, file);
      if ('failure' in result) return fail(400, { error: IMAGE_ERRORS[result.failure]() });
      pending = result.pending;
    } else if (form.get('removeImage') === '1' && (await removeOwnClanImage(user.id))) {
      return fail(403, { error: m.clan_owner_only() });
    }
    const input: ClanLookInput = {};
    for (const field of ['frame', 'banner', 'background'] as const) {
      const value = form.get(field);
      if (typeof value === 'string') input[field] = value;
    }
    const failure = await saveClanLook(user.id, params.slug, input);
    if (failure === 'frame') return fail(403, { error: m.frame_unknown() });
    if (failure) return fail(403, { error: m.clan_owner_only() });
    return { success: pending ? m.clan_image_pending() : m.customize_saved() };
  },

  // Un nom contraire aux règles : le clan en prend un neutre, son chef doit en choisir un autre.
  flagName: async ({ params, locals }) => {
    if (!locals.user || locals.user.role === 'USER') error(404, m.not_found());
    const clanId = await clanIdBySlug(params.slug);
    if (!clanId) error(404, m.gone());
    await flagClanName(clanId);
    redirect(303, '/clans');
  },
  // Un emblème déplacé disparaît ; le chef peut en envoyer un autre.
  removeImage: async ({ params, locals }) => {
    if (!locals.user || locals.user.role === 'USER') error(404, m.not_found());
    await removeClanImage(params.slug);
  },
  // Une présentation déplacée disparaît ; le chef peut en écrire une autre.
  removeDescription: async ({ params, locals }) => {
    if (!locals.user || locals.user.role === 'USER') error(404, m.not_found());
    const clanId = await clanIdBySlug(params.slug);
    if (!clanId) error(404, m.gone());
    await clearClanDescription(clanId);
  },
};
