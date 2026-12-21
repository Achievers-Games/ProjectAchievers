import { Prisma, type PrismaClient } from '#prisma';
import { m } from '#lib/paraglide/messages';
import { isProfane } from '#lib/profanity';
import { slugify } from '#lib/slug';
import { checkClanAchievements } from '../clan-achievements';
import { clanImageUrl } from '../clan-image';
import { toBanner } from '../profile-art';
import { randomToken } from '../crypto';
import { db } from '../db';
import { HEAVY_MIN_AGE, HEAVY_TTL, publicCache } from '../public-cache';
import { playerScores, rankedUser } from '../queries/shared';
import { notify } from '../push';
import { relationWith } from './friends';
import { MAX_CLAN_MEMBERS, inviteNotice, personSelect, type SocialFailure } from './shared';

export async function clanMateIds(userId: string) {
  const membership = await db.clanMember.findUnique({
    where: { userId },
    select: { clan: { select: { members: { select: { userId: true } } } } },
  });
  return (
    membership?.clan.members.map((member) => member.userId).filter((id) => id !== userId) ?? []
  );
}

export async function myClan(userId: string) {
  const membership = await db.clanMember.findUnique({
    where: { userId },
    select: {
      role: true,
      clan: {
        select: {
          id: true,
          name: true,
          slug: true,
          flaggedName: true,
          description: true,
          imageAt: true,
          imagePending: true,
          frame: true,
          conversation: { select: { id: true } },
          members: {
            orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
            select: { role: true, user: { select: personSelect } },
          },
        },
      },
    },
  });
  const invites = await db.clanInvite.findMany({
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
  return {
    membership,
    invites: invites.map(({ clan }) => ({
      id: clan.id,
      name: clan.name,
      slug: clan.slug,
      frame: clan.frame,
      image: clanImageUrl(clan),
    })),
  };
}

export async function createClan(userId: string, name: string): Promise<SocialFailure | null> {
  if (await db.clanMember.count({ where: { userId } })) return 'in_clan';
  try {
    const clan = await db.clan.create({
      data: {
        name,
        slug: slugify(name) || `clan-${randomToken(6).toLowerCase()}`,
        members: { create: { userId, role: 'OWNER' } },
        conversation: { create: { members: { create: { userId } } } },
      },
      select: { id: true },
    });
    // Le clan hérite tout de suite de l'historique de son fondateur.
    await checkClanAchievements(clan.id);
    return null;
  } catch (cause) {
    if (cause instanceof Prisma.PrismaClientKnownRequestError && cause.code === 'P2002') {
      return 'name_taken';
    }
    throw cause;
  }
}

/** Le chef donne un nouveau nom au clan, et lève ainsi une demande de la modération. */
export async function renameClan(userId: string, name: string): Promise<SocialFailure | null> {
  const membership = await db.clanMember.findUnique({ where: { userId } });
  if (membership?.role !== 'OWNER') return 'owner_only';
  try {
    await db.clan.update({
      where: { id: membership.clanId },
      data: {
        name,
        slug: slugify(name) || `clan-${randomToken(6).toLowerCase()}`,
        flaggedName: null,
      },
      select: { id: true },
    });
    return null;
  } catch (cause) {
    if (cause instanceof Prisma.PrismaClientKnownRequestError && cause.code === 'P2002') {
      return 'name_taken';
    }
    throw cause;
  }
}

/** Le chef présente son clan ; une présentation vide l'efface. */
export async function describeClan(
  userId: string,
  description: string | null,
): Promise<SocialFailure | null> {
  const membership = await db.clanMember.findUnique({ where: { userId } });
  if (membership?.role !== 'OWNER') return 'owner_only';
  await db.clan.update({
    where: { id: membership.clanId },
    data: { description: description || null },
    select: { id: true },
  });
  return null;
}

/** La modération efface une présentation déplacée ; le chef peut en écrire une autre. */
export async function clearClanDescription(clanId: string) {
  await db.clan.update({
    where: { id: clanId },
    data: { description: null },
    select: { id: true },
  });
}

/**
 * Retire un nom contraire aux règles : le clan prend aussitôt un nom neutre,
 * et son chef est prévenu qu'il doit en choisir un autre.
 */
export async function flagClanName(clanId: string) {
  const clan = await db.clan.findUnique({
    where: { id: clanId },
    select: { name: true, flaggedName: true, members: { where: { role: 'OWNER' } } },
  });
  if (!clan || clan.flaggedName) return false;
  const token = randomToken(6).toLowerCase();
  await db.clan.update({
    where: { id: clanId },
    data: { name: `Clan #${token}`, slug: `clan-${token}`, flaggedName: clan.name },
    select: { id: true },
  });
  for (const owner of clan.members) {
    notify(owner.userId, 'digest', `clan-nom:${clanId}`, (locale) => ({
      title: m.clan_rename_push_title({}, { locale }),
      body: m.clan_rename_push_body({ name: clan.name }, { locale }),
      url: '/clan',
    }));
  }
  return true;
}

/** Les noms créés avant qu'un mot entre dans le filtre : ils sont retirés au balayage suivant. */
export async function flagProfaneClans() {
  const clans = await db.clan.findMany({
    where: { flaggedName: null },
    select: { id: true, name: true },
  });
  let flagged = 0;
  for (const clan of clans) {
    if (isProfane(clan.name) && (await flagClanName(clan.id))) flagged++;
  }
  return flagged;
}

/** Le chef et ses officiers invitent leurs amis ; personne n'entre sans avoir accepté. */
export async function inviteToClan(
  userId: string,
  friendId: string,
): Promise<SocialFailure | 'joined' | null> {
  const membership = await db.clanMember.findUnique({ where: { userId } });
  if (!membership || membership.role === 'MEMBER') return 'officer_only';
  if (await db.clanMember.count({ where: { userId: friendId } })) return 'in_clan';
  if ((await db.clanMember.count({ where: { clanId: membership.clanId } })) >= MAX_CLAN_MEMBERS)
    return 'clan_full';
  if ((await relationWith(userId, friendId)) !== 'friends') return 'not_friends';
  // L'ami avait déjà demandé à entrer : l'invitation vaut acceptation de sa demande.
  const asked = await db.clanRequest.count({
    where: { clanId: membership.clanId, userId: friendId },
  });
  if (asked) return (await admitToClan(membership.clanId, friendId, { welcome: true })) ?? 'joined';
  await db.clanInvite.createMany({
    data: [{ clanId: membership.clanId, userId: friendId }],
    skipDuplicates: true,
  });
  const { slug } = await db.clan.findUniqueOrThrow({
    where: { id: membership.clanId },
    select: { slug: true },
  });
  await inviteNotice(friendId, userId, 'clan', slug);
  return null;
}

/** Le chef et ses officiers retirent une invitation que l'ami n'a pas encore acceptée. */
export async function cancelClanInvite(userId: string, friendId: string) {
  const membership = await db.clanMember.findUnique({ where: { userId } });
  if (!membership || membership.role === 'MEMBER') return 'officer_only' as const;
  await db.clanInvite.deleteMany({ where: { clanId: membership.clanId, userId: friendId } });
  return null;
}

export async function acceptClanInvite(
  userId: string,
  clanId: string,
): Promise<SocialFailure | null> {
  const invite = await db.clanInvite.findUnique({ where: { clanId_userId: { clanId, userId } } });
  if (!invite) return 'not_found';
  return admitToClan(clanId, userId);
}

/**
 * Fait entrer un joueur, par invitation ou par demande acceptée. Le clan est verrouillé le temps
 * de compter : deux entrées simultanées ne peuvent pas dépasser le plafond.
 */
export async function admitToClan(
  clanId: string,
  userId: string,
  { welcome = false } = {},
): Promise<SocialFailure | null> {
  const failure = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Clan" WHERE id = ${clanId} FOR UPDATE`;
    if (await tx.clanMember.count({ where: { userId } })) return 'in_clan' as const;
    if ((await tx.clanMember.count({ where: { clanId } })) >= MAX_CLAN_MEMBERS)
      return 'clan_full' as const;
    const conversation = await tx.conversation.findUniqueOrThrow({
      where: { clanId },
      select: { id: true },
    });
    // Le joueur entre ici : ses autres demandes et invitations n'ont plus lieu d'être.
    await tx.clanInvite.deleteMany({ where: { userId } });
    await tx.clanRequest.deleteMany({ where: { userId } });
    await tx.clanMember.create({ data: { clanId, userId } });
    await tx.conversationMember.create({ data: { conversationId: conversation.id, userId } });
    return null;
  });
  if (failure) return failure;
  // Accepté par le chef ou un officier : le joueur n'était pas là, on le prévient.
  if (welcome) {
    const clan = await db.clan.findUniqueOrThrow({
      where: { id: clanId },
      select: { name: true, slug: true },
    });
    notify(userId, 'invite', `clan-bienvenue:${clanId}`, (locale) => ({
      title: clan.name,
      body: m.push_clan_welcome({}, { locale }),
      url: `/clans/${clan.slug}`,
    }));
  }
  // Un nouveau membre peut faire franchir un palier au clan : il le partage alors avec lui.
  await checkClanAchievements(clanId);
  return null;
}

export async function declineClanInvite(userId: string, clanId: string) {
  await db.clanInvite.deleteMany({ where: { clanId, userId } });
}

/** Le clan survit au départ de son chef : un officier, sinon le plus ancien membre, prend sa place. */
export async function leaveClan(
  userId: string,
  client: Pick<PrismaClient, 'clan' | 'clanMember' | 'conversationMember'> = db,
) {
  const membership = await client.clanMember.findUnique({
    where: { userId },
    select: { clanId: true, role: true, clan: { select: { conversation: true } } },
  });
  if (!membership) return;
  const { clanId, role, clan } = membership;

  // Un départ et une exclusion peuvent se croiser : seul celui qui retire la ligne poursuit.
  const { count } = await client.clanMember.deleteMany({ where: { userId } });
  if (count === 0) return;
  if (clan.conversation) {
    await client.conversationMember.deleteMany({
      where: { conversationId: clan.conversation.id, userId },
    });
  }
  // L'ordre de l'énumération place le chef puis les officiers avant les membres.
  const next = await client.clanMember.findFirst({
    where: { clanId },
    orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
  });
  // Les deux derniers membres peuvent partir en même temps : le second ne trouve plus rien à effacer.
  if (!next) await client.clan.deleteMany({ where: { id: clanId } });
  else if (role === 'OWNER') {
    await client.clanMember.update({ where: { userId: next.userId }, data: { role: 'OWNER' } });
  }
}

const publicMembers = { user: { isPublic: true } };

/**
 * Les clans classés au score cumulé de leurs membres publics, calculé comme au classement, avec
 * la bannière choisie par leur chef pour les montrer en cartes. Le calcul relit les succès de tous
 * les membres (plus d'une seconde sur le NAS) : il passe par le cache public, que toute écriture
 * sur un clan vide (`hooks.server.ts`).
 */
export const listClans = () => publicCache.read('clans', readClans, HEAVY_TTL, HEAVY_MIN_AGE);

async function readClans() {
  const rows = await db.$queryRaw<
    {
      id: string;
      name: string;
      slug: string;
      imageAt: Date | null;
      imagePending: boolean;
      frame: string | null;
      bannerName: string | null;
      bannerSlug: string | null;
      headerUrl: string | null;
      heroUrl: string | null;
      artUrl: string | null;
      members: bigint;
      total: bigint;
      points: bigint;
    }[]
  >`
    -- Seuls les membres d'un clan comptent : inutile de noter tout le site.
    WITH ${playerScores((userId) => Prisma.sql`${userId} IN (SELECT "userId" FROM "ClanMember")`)}
    SELECT c.id, c.name, c.slug, c."imageAt", c."imagePending", c.frame,
      g.name AS "bannerName", g.slug AS "bannerSlug", g."headerUrl", g."heroUrl", g."artUrl",
      count(DISTINCT u.id) AS members,
      count(DISTINCT cm."userId") AS total,
      COALESCE(sum(CASE WHEN u.id IS NOT NULL THEN COALESCE(s.score, 0) ELSE 0 END), 0)::bigint
        AS points
    FROM "Clan" c
    LEFT JOIN "ClanMember" cm ON cm."clanId" = c.id
    LEFT JOIN "User" u ON u.id = cm."userId" AND u."isPublic" AND ${rankedUser('u')}
    LEFT JOIN scores s ON s."userId" = cm."userId"
    -- Un jeu pour adultes n'habille jamais un clan, même choisi avant d'être classé ainsi.
    LEFT JOIN "Game" g ON g.id = c."bannerGameId" AND NOT g."adultOnly"
    GROUP BY c.id, g.id
    ORDER BY points DESC, c.name`;
  return rows.map(
    ({ imageAt, imagePending, bannerName, bannerSlug, headerUrl, heroUrl, artUrl, ...row }) => ({
      ...row,
      image: clanImageUrl({ slug: row.slug, imageAt, imagePending }),
      banner:
        bannerName && bannerSlug && headerUrl
          ? toBanner({ name: bannerName, slug: bannerSlug, headerUrl, heroUrl, artUrl }).images
          : null,
      members: Number(row.members),
      total: Number(row.total),
      points: Number(row.points),
      open: Number(row.total) < MAX_CLAN_MEMBERS,
    }),
  );
}

export type ClanSummary = Awaited<ReturnType<typeof readClans>>[number];

/**
 * Le classement des clans, avec la place et le rôle du joueur dans le sien : la communauté et la
 * liste des clans le mettent en tête, à portée de clic.
 */
export async function clanBoard(userId: string | null) {
  const [clans, membership] = await Promise.all([
    listClans(),
    userId
      ? db.clanMember.findUnique({ where: { userId }, select: { clanId: true, role: true } })
      : null,
  ]);
  const index = membership ? clans.findIndex((clan) => clan.id === membership.clanId) : -1;
  const mine =
    membership && index >= 0 ? { ...clans[index]!, rank: index + 1, role: membership.role } : null;
  return { clans, mine };
}

/** Page publique : le récapitulatif d'un clan, sans les profils privés. */
export async function clanPage(slug: string) {
  const clan = await db.clan.findUnique({
    where: { slug },
    select: {
      name: true,
      slug: true,
      description: true,
      createdAt: true,
      imageAt: true,
      imagePending: true,
      frame: true,
      members: {
        where: publicMembers,
        orderBy: { joinedAt: 'asc' },
        select: { role: true, user: { select: personSelect } },
      },
    },
  });
  if (!clan) return null;

  const counts = await db.userAchievement.groupBy({
    by: ['userId'],
    where: { userId: { in: clan.members.map((member) => member.user.id) } },
    _count: { _all: true },
  });
  const byUser = new Map(counts.map((row) => [row.userId, row._count._all]));
  const members = clan.members
    .map(({ role, user: { id, ...user } }) => ({
      role,
      user,
      achievements: byUser.get(id) ?? 0,
    }))
    .sort((a, b) => b.achievements - a.achievements);
  return {
    name: clan.name,
    slug: clan.slug,
    description: clan.description,
    createdAt: clan.createdAt,
    image: clanImageUrl(clan),
    frame: clan.frame,
    members,
    achievements: members.reduce((sum, member) => sum + member.achievements, 0),
  };
}

/**
 * Un officier exclut les membres, le chef exclut aussi les officiers. Personne n'exclut le
 * chef, et on ne s'exclut pas soi-même : on quitte son clan.
 */
export async function kickFromClan(
  userId: string,
  memberId: string,
): Promise<SocialFailure | null> {
  const membership = await db.clanMember.findUnique({ where: { userId } });
  if (!membership || membership.role === 'MEMBER') return 'officer_only';
  if (memberId === userId) return 'self';
  const target = await db.clanMember.findUnique({ where: { userId: memberId } });
  if (!target || target.clanId !== membership.clanId) return 'not_found';
  if (target.role === 'OWNER') return 'owner_only';
  if (membership.role === 'OFFICER' && target.role === 'OFFICER') return 'officer_only';
  await leaveClan(memberId);
  return null;
}

/** Seul le chef nomme et rétrograde les officiers ; jamais lui-même. */
export async function setClanRole(
  userId: string,
  memberId: string,
  role: 'OFFICER' | 'MEMBER',
): Promise<SocialFailure | null> {
  const membership = await db.clanMember.findUnique({ where: { userId } });
  if (membership?.role !== 'OWNER') return 'owner_only';
  if (memberId === userId) return 'self';
  const target = await db.clanMember.findUnique({ where: { userId: memberId } });
  if (!target || target.clanId !== membership.clanId) return 'not_found';
  if (target.role === 'OWNER') return 'owner_only';
  await db.clanMember.update({ where: { userId: memberId }, data: { role } });
  return null;
}

export const clanIdBySlug = async (slug: string) =>
  (await db.clan.findUnique({ where: { slug }, select: { id: true } }))?.id ?? null;

/** Un emblème déplacé disparaît ; le chef peut en envoyer un autre. */
export async function removeClanImage(slug: string) {
  await db.clan.updateMany({
    where: { slug },
    data: { image: null, imageType: null, imageAt: null, imagePending: false },
  });
}
