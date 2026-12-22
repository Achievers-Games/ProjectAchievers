import { logger } from '#lib/logger';
import { db } from '../db';
import { refreshHomeRails } from '../home-rails';
import { refreshPublicCache } from '../public-cache';
import { backgroundWork } from '../workload';
import { grantStarter } from '../shards';
import { SyncError } from './errors';
import { publishSync, type SyncEvent } from './events';
import { recentUnlocks } from './store';
import { SYNCERS } from './registry';
import { steamDailyPass } from './steam-catchup';
import { afterSteamSync } from './steam-privacy';
import {
  rareCards,
  syncUser,
  announceUnlock,
  announceCards,
  reviewSiteAchievements,
  MAX_REWARDS,
} from './announcements';
import type { ProviderSync, SyncJob } from './types';

const log = logger('Synchronisation');

/** Un navigateur déconnecté ne doit pas faire échouer l'import qu'il observait. */
function reportSync(userId: string, event: SyncEvent) {
  try {
    publishSync(userId, event);
  } catch (cause) {
    log.error('Progression :', cause);
  }
}

/**
 * Le bouton sur un compte Steam déjà importé : la tournée quotidienne (jeux des deux dernières
 * semaines, bibliothèque, apparence). Chaque jeu qui a bougé s'y annonce lui-même, succès et
 * cartes compris, comme en jouant. Le décompte final n'en refait donc pas l'annonce.
 */
async function steamLightPass(userId: string) {
  await steamDailyPass(userId);
  const games = await db.userGame.count({ where: { userId, game: { platform: 'STEAM' } } });
  return { games, achievements: 0 };
}

export function runSync(job: SyncJob) {
  return backgroundWork(
    `Synchronisation ${job.provider}`,
    (yieldSlot) =>
      runAccountSync(job, yieldSlot)
        .finally(refreshPublicCache)
        // Dans le créneau de la synchro : l'accueil trouve ses suggestions prêtes.
        .finally(() =>
          refreshHomeRails(job.userId).catch((cause) => log.error('Suggestions :', cause)),
        )
        .finally(async () => {
          if (job.provider !== 'STEAM') return;
          try {
            await afterSteamSync(job.userId);
          } catch (cause) {
            log.error('Suivi Steam :', cause);
          }
        }),
    // Même ordre dans le budget de fond : présent, puis absent, puis entretien.
    job.background ? 0 : 1,
  );
}

async function runAccountSync(
  { userId, provider, quiet, light }: SyncJob,
  yieldSlot: () => Promise<void>,
) {
  const syncer = SYNCERS[provider];
  if (!syncer) return;

  const where = { userId_provider: { userId, provider } };
  const account = await db.linkedAccount.findUnique({ where });
  if (!account) return;

  const user = await syncUser(userId);
  // Une seule requête : une tâche restée en file ne double jamais une synchronisation en cours.
  const { count } = await db.linkedAccount.updateMany({
    where: { userId, provider, syncStatus: { not: 'SYNCING' } },
    data: { syncStatus: 'SYNCING', syncError: null },
  });
  if (count === 0) return;

  // Le compte est déjà marqué en cours : un échec ici ne doit pas l'y laisser jusqu'au redémarrage.
  const run = await db.syncRun
    .create({ data: { userId, provider, status: 'SYNCING' } })
    .catch(async (cause: unknown) => {
      await db.linkedAccount.update({
        where,
        data: { syncStatus: 'FAILED', syncError: 'sync_failed_retry' },
      });
      reportSync(userId, {
        provider,
        status: 'FAILED',
        processed: 0,
        total: 0,
        error: 'sync_failed_retry',
        quiet,
      });
      throw cause;
    });
  reportSync(userId, { provider, status: 'SYNCING', processed: 0, total: 0 });

  // Sans relevé initial fiable, on importe mais on évite de révéler des cartes anciennes.
  const before = await rareCards(userId).catch((cause) => {
    log.error('Relevé des cartes :', cause);
    return null;
  });
  let result: Awaited<ReturnType<ProviderSync>>;

  try {
    const hiddenGames = await db.userGame.findMany({
      where: { userId, hidden: true },
      select: { gameId: true },
    });
    const hidden = new Set(hiddenGames.map((row) => row.gameId));
    result =
      provider === 'STEAM' && light && account.lastSyncedAt
        ? await steamLightPass(userId)
        : await syncer({
            userId,
            account,
            yieldSlot,
            report: (processed, total, game) =>
              reportSync(userId, { provider, status: 'SYNCING', processed, total, game }),
            onUnlocked: (game, count) => {
              if (!hidden.has(game.id)) {
                try {
                  announceUnlock(user, userId, game, count);
                } catch (cause) {
                  log.error('Annonce des succès :', cause);
                }
              }
            },
          });

    const finishedAt = new Date();
    await db.$transaction(
      async (tx) => {
        // Le premier import rétablit les dates historiques avant d'être marqué terminé.
        if (!account.lastSyncedAt)
          await tx.$executeRaw`
        UPDATE "UserAchievement" ua SET "createdAt" = ua."unlockedAt"
        FROM "Achievement" a JOIN "Game" g ON g.id = a."gameId"
        WHERE ua."achievementId" = a.id AND ua."userId" = ${userId}
          AND g.platform = CAST(${provider} AS "Platform")`;
        await tx.syncRun.update({
          where: { id: run.id },
          data: { status: 'COMPLETED', ...result, finishedAt },
        });
        await tx.linkedAccount.update({
          where,
          data: { syncStatus: 'COMPLETED', lastSyncedAt: finishedAt },
        });
      },
      { timeout: 60_000 },
    );
  } catch (error) {
    const known = error instanceof SyncError;
    if (!known) log.error(`Synchronisation ${provider} :`, error);
    const message = known ? error.message : 'sync_failed_retry';
    const status = known && error.needsRelink ? 'NEEDS_RELINK' : 'FAILED';

    await db.$transaction([
      db.syncRun.update({
        where: { id: run.id },
        data: { status: 'FAILED', error: message, finishedAt: new Date() },
      }),
      db.linkedAccount.update({ where, data: { syncStatus: status, syncError: message } }),
    ]);
    reportSync(userId, { provider, status, processed: 0, total: 0, error: message, quiet });
    return;
  }

  // L'import est validé. Une erreur de récompense ou d'affichage ne le requalifie plus en échec.
  if (!account.lastSyncedAt)
    await grantStarter(userId).catch((cause) => log.error('Capital de départ :', cause));
  const rewards = before
    ? await announceCards(user, userId, before).catch((cause) => {
        log.error('Annonce des cartes :', cause);
        return [];
      })
    : [];
  if (result.achievements > 0)
    await reviewSiteAchievements(userId).catch((cause) => log.error('Succès du site :', cause));
  const unlocks =
    result.achievements > 0
      ? await recentUnlocks(userId).catch((cause) => {
          log.error('Succès récents :', cause);
          return undefined;
        })
      : undefined;
  reportSync(userId, {
    provider,
    status: 'COMPLETED',
    processed: result.games,
    total: result.games,
    achievements: result.achievements,
    unlocks,
    quiet,
    rewards: rewards.slice(0, MAX_REWARDS),
    moreRewards: Math.max(0, rewards.length - MAX_REWARDS),
  });
}
