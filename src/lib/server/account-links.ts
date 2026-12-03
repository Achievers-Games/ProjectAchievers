import type { Provider } from '#prisma';
import { db } from './db';
import { OAUTH_PROVIDERS } from './providers';
import { lockSteamAccount } from './steam-integrity';
import { enqueueSync, refreshAccounts, SYNC_DELAYS } from './sync/scheduling';

/** Tout fournisseur qui ouvre une session, Epic et Blizzard compris. */
const LOGIN_PROVIDERS = new Set<Provider>(Object.values(OAUTH_PROVIDERS));

export async function syncLinkedAccount(userId: string, provider: Provider) {
  const account = await db.linkedAccount.findUnique({
    where: { userId_provider: { userId, provider } },
    select: { syncStatus: true },
  });
  if (!account) return 'not_linked';
  if (account.syncStatus === 'QUEUED' || account.syncStatus === 'SYNCING') return 'busy';
  // Un compte à reconnecter peut toujours réessayer ; les autres gardent le délai manuel.
  const started =
    account.syncStatus === 'NEEDS_RELINK'
      ? await enqueueSync(userId, provider)
      : (await refreshAccounts(userId, SYNC_DELAYS.manual, false, provider)) > 0;
  return started ? null : 'wait';
}

export async function unlinkAccount(userId: string, provider: Provider) {
  return db.$transaction(async (tx) => {
    // Deux demandes simultanées ne peuvent pas retirer chacune le dernier autre accès.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-links:${userId}`}, 0))::text`;
    const accounts = await tx.linkedAccount.findMany({
      where: { userId },
      select: { provider: true, providerUserId: true, syncStatus: true, frameUrl: true },
    });
    const target = accounts.find((account) => account.provider === provider);
    if (!target) return 'not_linked';
    if (target.syncStatus === 'QUEUED' || target.syncStatus === 'SYNCING') return 'busy';
    if (
      !accounts.some(
        (account) => account.provider !== provider && LOGIN_PROVIDERS.has(account.provider),
      )
    ) {
      return 'last_login';
    }
    if (provider === 'STEAM') {
      await lockSteamAccount(tx, target.providerUserId);
      await tx.steamIntegrityReview.updateMany({
        where: { userId, steamId: target.providerUserId },
        data: { userId: null },
      });
    }
    if (target.frameUrl) {
      await tx.user.updateMany({
        where: { id: userId, frame: target.frameUrl },
        data: { frame: null, frameMotionUrl: null },
      });
    }
    await tx.linkedAccount.delete({ where: { userId_provider: { userId, provider } } });
    if (provider !== 'DISCORD' && provider !== 'GOOGLE' && provider !== 'EPIC') {
      await tx.pinnedGame.deleteMany({ where: { userId, game: { platform: provider } } });
      await tx.userAchievement.deleteMany({
        where: { userId, achievement: { game: { platform: provider } } },
      });
      await tx.userGame.deleteMany({ where: { userId, game: { platform: provider } } });
    }
    return null;
  });
}
