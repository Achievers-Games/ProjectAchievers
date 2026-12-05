import { m } from '#lib/paraglide/messages';
import { db } from '../db';
import { notify } from '../push';
import { clanImageUrl } from '../clan-image';
import { acceptClanInvite, admitToClan } from './clans';
import { MAX_CLAN_MEMBERS, isBlocked, personSelect, type SocialFailure } from './shared';

/**
 * Une demande d'adhésion se passe d'amitié : elle arrive chez le chef et les officiers, qui
 * acceptent ou refusent.
 */
export async function requestToJoinClan(
  userId: string,
  clanId: string,
): Promise<SocialFailure | null> {
  const clan = await db.clan.findUnique({
    where: { id: clanId },
    select: {
      name: true,
      members: { select: { userId: true, role: true } },
    },
  });
  if (!clan) return 'not_found';
  if (await db.clanMember.count({ where: { userId } })) return 'in_clan';
  if (clan.members.length >= MAX_CLAN_MEMBERS) return 'clan_full';

  // Un joueur bloqué par le chef ou un officier (ou qui les a bloqués) ne leur écrit pas, même
  // par une demande d'adhésion.
  const managers = clan.members.filter((member) => member.role !== 'MEMBER');
  const blocked = await Promise.all(managers.map((member) => isBlocked(userId, member.userId)));
  if (blocked.some(Boolean)) return 'blocked';

  // Une invitation du même clan attend déjà : la demande vaut acceptation, sans attendre.
  const invited = await db.clanInvite.count({ where: { clanId, userId } });
  if (invited) return acceptClanInvite(userId, clanId);

  await db.clanRequest.createMany({ data: [{ clanId, userId }], skipDuplicates: true });

  const { displayName: name } = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { displayName: true },
  });
  for (const member of managers) {
    notify(member.userId, 'digest', `clan-demande:${clanId}:${userId}`, (locale) => ({
      title: m.clan_request_push_title({}, { locale }),
      body: m.clan_request_push_body({ name, clan: clan.name }, { locale }),
      url: '/clan#demandes',
    }));
  }
  return null;
}

/** Le chef et les officiers acceptent une demande de leur clan. */
export async function acceptClanRequest(
  userId: string,
  memberId: string,
): Promise<SocialFailure | null> {
  const membership = await db.clanMember.findUnique({ where: { userId } });
  if (!membership || membership.role === 'MEMBER') return 'officer_only';
  const request = await db.clanRequest.findUnique({
    where: { clanId_userId: { clanId: membership.clanId, userId: memberId } },
  });
  if (!request) return 'not_found';
  return admitToClan(membership.clanId, memberId, { welcome: true });
}

export async function declineClanRequest(userId: string, memberId: string) {
  const membership = await db.clanMember.findUnique({ where: { userId } });
  if (!membership || membership.role === 'MEMBER') return 'officer_only';
  await db.clanRequest.deleteMany({
    where: { clanId: membership.clanId, userId: memberId },
  });
  return null;
}

/** Les demandes du clan que je gère : rien pour un simple membre. */
export async function clanRequests(userId: string) {
  const membership = await db.clanMember.findUnique({
    where: { userId },
    select: { clanId: true, role: true },
  });
  if (!membership || membership.role === 'MEMBER') return [];
  return db.clanRequest.findMany({
    where: { clanId: membership.clanId },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true, user: { select: personSelect } },
  });
}

/** Le joueur retire sa demande tant que personne n'y a répondu. */
export async function cancelClanRequest(userId: string, clanId: string) {
  await db.clanRequest.deleteMany({ where: { clanId, userId } });
}

/** Les demandes que j'ai envoyées et qui attendent encore une réponse. */
export async function sentClanRequests(userId: string) {
  const rows = await db.clanRequest.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    select: {
      clan: {
        select: {
          id: true,
          name: true,
          slug: true,
          imageAt: true,
          imagePending: true,
          frame: true,
        },
      },
    },
  });
  return rows.map(({ clan }) => ({
    id: clan.id,
    name: clan.name,
    slug: clan.slug,
    frame: clan.frame,
    image: clanImageUrl(clan),
  }));
}

/**
 * Où en est un joueur face à un clan qu'il ne gère pas : invité, demande en attente, déjà dans
 * un autre clan, ou libre d'y demander une place s'il en reste.
 */
export async function clanStanding(userId: string, clanId: string) {
  const [membership, invited, requested, size] = await Promise.all([
    db.clanMember.findUnique({
      where: { userId },
      select: { clanId: true, clan: { select: { name: true, slug: true } } },
    }),
    db.clanInvite.count({ where: { clanId, userId } }),
    db.clanRequest.count({ where: { clanId, userId } }),
    db.clanMember.count({ where: { clanId } }),
  ]);
  return {
    member: membership?.clanId === clanId,
    /** L'autre clan du joueur : il doit le quitter avant d'entrer dans celui-ci. */
    elsewhere: membership && membership.clanId !== clanId ? membership.clan : null,
    invited: invited > 0,
    requested: requested > 0,
    full: size >= MAX_CLAN_MEMBERS,
  };
}

export type ClanStanding = Awaited<ReturnType<typeof clanStanding>>;
