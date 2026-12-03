import { db } from './db';
import { queueAccountDeletion, queueAccountEvent } from './partner-webhooks';
import { forgetPresence } from './presence';
import { leaveClan } from './social';

/** Ce que la page Mon compte lit sur le joueur connecté : profil, comptes reliés, sessions, gains. */
export async function accountOverview(userId: string, sessionId: string) {
  const [profile, accounts, sessions, verification, frames, titles] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        displayName: true,
        profileTitle: true,
        handle: true,
        avatarUrl: true,
        avatarMotionUrl: true,
        frame: true,
        frameMotionUrl: true,
        isPublic: true,
        showOnline: true,
        showAdult: true,
        allowProfanity: true,
        pushMessages: true,
        pushInvites: true,
        pushEvents: true,
      },
    }),
    db.linkedAccount.findMany({
      where: { userId },
      select: {
        id: true,
        provider: true,
        displayName: true,
        avatarUrl: true,
        avatarMotionUrl: true,
        frameUrl: true,
        frameMotionUrl: true,
        syncStatus: true,
        syncError: true,
        lastSyncedAt: true,
        liveCheckedAt: true,
        playtimeHidden: true,
      },
    }),
    db.session.findMany({
      where: { userId, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      select: { id: true, userAgent: true, createdAt: true, lastUsedAt: true },
    }),
    db.psnVerification.findUnique({ where: { userId } }),
    db.userFrame.findMany({ where: { userId }, select: { frame: true } }),
    db.userTitle.findMany({ where: { userId }, select: { title: true } }),
  ]);
  return {
    profile,
    accounts,
    sessions: sessions.map((s) => ({ ...s, current: s.id === sessionId })),
    verification,
    frames: frames.map((row) => row.frame),
    titles: titles.map((row) => row.title),
  };
}

/** Les partenaires ne sont prévenus que d'un vrai changement. */
export async function setProfileVisibility(userId: string, isPublic: boolean) {
  const { count } = await db.user.updateMany({
    where: { id: userId, isPublic: !isPublic },
    data: { isPublic },
  });
  if (count) await queueAccountEvent(userId, 'user.updated');
  forgetPresence();
}

export async function setPushPreferences(
  userId: string,
  push: { messages: boolean; invites: boolean; events: boolean },
) {
  await db.user.update({
    where: { id: userId },
    data: { pushMessages: push.messages, pushInvites: push.invites, pushEvents: push.events },
  });
}

export async function setShowOnline(userId: string, showOnline: boolean) {
  await db.user.update({ where: { id: userId }, data: { showOnline } });
  forgetPresence();
}

export async function setAllowProfanity(userId: string, allowProfanity: boolean) {
  await db.user.update({ where: { id: userId }, data: { allowProfanity } });
}

export async function setShowAdult(userId: string, showAdult: boolean) {
  await db.user.update({ where: { id: userId }, data: { showAdult } });
}

/** Le fuseau du navigateur, pour les succès liés à l'heure du joueur. */
export async function setTimeZone(userId: string, timeZone: string) {
  await db.user.update({ where: { id: userId }, data: { timeZone } });
}

/** Ferme une autre session du joueur ; la session en cours n'est jamais concernée. */
export async function revokeSession(userId: string, currentSessionId: string, id: string) {
  await db.session.deleteMany({ where: { id, userId, NOT: { id: currentSessionId } } });
}

export async function revokeOtherSessions(userId: string, currentSessionId: string) {
  const { count } = await db.session.deleteMany({
    where: { userId, NOT: { id: currentSessionId } },
  });
  return count;
}

/** Supprime le compte et ce qui ne lui survit pas. La session du navigateur reste à fermer. */
export async function deleteAccount(userId: string) {
  await db.psnVerification.deleteMany({ where: { userId } });
  await leaveClan(userId);
  // Avant la suppression : après, plus rien ne dit quels partenaires suivaient ce joueur.
  await queueAccountDeletion(userId);
  await db.$transaction([
    // Une discussion à deux ne survit pas à l'un des deux : elle resterait orpheline.
    db.conversation.deleteMany({
      where: { directKey: { not: null }, members: { some: { userId } } },
    }),
    db.user.delete({ where: { id: userId } }),
  ]);
}
