import { db } from '#lib/server/db';
import { pushPublicKey } from '#lib/server/push';
import { themeOf } from '#lib/theme';
import { pendingInvites, unreadCount } from '#lib/server/social';
import { unseenNotices } from '#lib/server/notifications';
import { wallet } from '#lib/server/boosters';
import { canSeeCards } from '#lib/server/cards-launch';
import { steamPrivacy } from '#lib/server/sync/steam-http';
import { steamReviewState } from '#lib/steam-review-state';
import type { LayoutServerLoad } from './$types';
import { logger } from '#lib/logger';

const log = logger('Mise en page');
import { SEASON, SEASON_ANNOUNCEMENT_ID, seasonState } from '#lib/season';

const REVIEW_DAYS = 30;

/**
 * Les jeux dont la revue Steam touche aux points du joueur : en attente, bloqués, ou débloqués
 * récemment. La fenêtre d'information n'en montre que les changements qu'il n'a pas encore vus.
 */
async function playerSteamReviews(userId: string) {
  const since = new Date(Date.now() - REVIEW_DAYS * 86_400_000);
  const rows = await db.steamIntegrityReview.findMany({
    where: {
      userId,
      OR: [
        { status: { in: ['PENDING', 'REJECTED'] } },
        { suspendedAt: { not: null } },
        { status: 'APPROVED', reviewedAt: { gte: since }, openedAt: { gt: new Date(0) } },
      ],
    },
    orderBy: { openedAt: 'desc' },
    take: 30,
    select: {
      id: true,
      status: true,
      suspendedAt: true,
      openedAt: true,
      reviewedAt: true,
      game: { select: { name: true, slug: true } },
    },
  });
  return rows.flatMap((row) => {
    const state = steamReviewState(row);
    if (!state) return [];
    // Change à chaque nouvel état : un jeu bloqué puis débloqué se signale deux fois.
    const changedAt = Math.max(
      row.openedAt.getTime(),
      row.reviewedAt?.getTime() ?? 0,
      row.suspendedAt?.getTime() ?? 0,
    );
    return [{ id: row.id, state, key: `${row.id}:${state}:${changedAt}`, game: row.game }];
  });
}

export const load: LayoutServerLoad = async ({ locals, cookies, depends }) => {
  depends('app:sync');
  depends('app:invites');
  depends('app:notices');
  const started = performance.now();
  const [unread, invites, unseen, steam, steamReviews, cards] = locals.user
    ? await Promise.all([
        unreadCount(locals.user.id),
        pendingInvites(locals.user.id),
        unseenNotices(locals.user.id),
        // Steam cache des jeux à ce joueur : le site le lui dit, où qu'il soit.
        db.linkedAccount.findUnique({
          where: { userId_provider: { userId: locals.user.id, provider: 'STEAM' } },
          select: { playtimeHidden: true, syncError: true },
        }),
        playerSteamReviews(locals.user.id),
        // Les éclats et les boosters n'existent pas pour qui ne les voit pas encore.
        canSeeCards(locals.user) ? wallet(locals.user.id) : null,
      ])
    : [0, { friends: 0, clans: 0 }, 0, null, [], null];
  const elapsed = Math.round(performance.now() - started);
  // Mesure du 21/12 : l'accueil connecté reste lent alors que ses propres lectures sont gardées.
  if (elapsed >= 300) log.warn('Lectures du compte lentes', { durationMs: elapsed });
  return {
    seasonAnnouncement:
      seasonState(SEASON) === 'running'
        ? {
            id: SEASON_ANNOUNCEMENT_ID,
            tiers: SEASON.tiers,
            goal: SEASON.goal,
            endsAt: SEASON.endsAt,
          }
        : null,
    unread,
    invites,
    notices: { unseen },
    steamPrivacy: steam && steamPrivacy(steam),
    steamReviews,
    /** Le solde d'éclats et l'entrée « Collection » du menu ; `null` pour les joueurs. */
    cards,
    pushKey: pushPublicKey(),
    user: locals.user && {
      id: locals.user.id,
      handle: locals.user.handle,
      displayName: locals.user.displayName,
      timeZone: locals.user.timeZone,
      avatarUrl: locals.user.avatarUrl,
      avatarMotionUrl: locals.user.avatarMotionUrl,
      frame: locals.user.frame,
      frameMotionUrl: locals.user.frameMotionUrl,
      role: locals.user.role,
      allowProfanity: locals.user.allowProfanity,
    },
    theme: themeOf(cookies.get('pa_theme')),
  };
};
