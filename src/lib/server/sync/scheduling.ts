import type { Provider, SyncStatus } from '#prisma';
import { logger } from '#lib/logger';
import { db } from '../db';
import { availableProviders } from '../providers';
import { rateLimit } from '../rate-limit';
import { backgroundWork } from '../workload';
import { reviewSiteAchievements } from './announcements';
import { boss, SYNC_QUEUE } from './broker';
import { publishSync } from './events';
import { SYNCERS } from './registry';
import type { SyncJob } from './types';

const log = logger('Synchronisation');

/** Une synchronisation échouée attend avant qu'une visite ne la remette en file. */
const FAILED_SYNC_COOLDOWN = 60 * 60 * 1000;

export async function enqueueSync(
  userId: string,
  provider: Provider,
  quiet = false,
  background = false,
  light = false,
) {
  if (!SYNCERS[provider] || !availableProviders()[provider]) return false;

  const instance = await boss();
  const job: SyncJob = { userId, provider, quiet, background, ...(light && { light }) };
  // L'état et la tâche sont validés ensemble, même si le processus s'arrête brutalement.
  const queued = await db.$transaction(async (tx) => {
    const { count } = await tx.linkedAccount.updateMany({
      where: { userId, provider, syncStatus: { notIn: ['QUEUED', 'SYNCING'] } },
      data: { syncStatus: 'QUEUED', syncError: null },
    });
    if (count === 0) return false;
    const id = await instance.send(SYNC_QUEUE, job, {
      retryLimit: 1,
      retryDelay: 60,
      // Une visite ou une demande explicite sort de la file avant le rattrapage des absents.
      priority: background ? 0 : 10,
      db: {
        executeSql: async (sql, values = []) => ({
          rows: await tx.$queryRawUnsafe(sql, ...values),
        }),
      },
    });
    if (!id) throw new Error('La tâche de synchronisation n’a pas été créée.');
    return true;
  });
  if (!queued) return false;
  publishSync(userId, { provider, status: 'QUEUED', processed: 0, total: 0 });
  return true;
}

/** Relance les comptes arrivés à échéance, avec une pause plus longue après un échec. */
export async function refreshAccounts(
  userId: string,
  cooldown: number | ((provider: Provider) => number),
  quiet = false,
  only?: Provider,
) {
  const wait = typeof cooldown === 'number' ? () => cooldown : cooldown;
  const providers = only ? [only] : (Object.keys(SYNCERS) as Provider[]);
  const [accounts, recent] = await Promise.all([
    db.linkedAccount.findMany({
      where: {
        userId,
        provider: { in: providers },
        syncStatus: { in: ['IDLE', 'COMPLETED', 'FAILED'] },
      },
      select: { provider: true, syncStatus: true, lastSyncedAt: true },
    }),
    db.syncRun.groupBy({
      by: ['provider', 'status'],
      where: { userId },
      _max: { startedAt: true },
    }),
  ]);
  const lastRun = new Map<Provider, { startedAt: number; status: SyncStatus }>();
  for (const run of recent) {
    const startedAt = run._max.startedAt?.getTime() ?? 0;
    if (startedAt > (lastRun.get(run.provider)?.startedAt ?? 0)) {
      lastRun.set(run.provider, { startedAt, status: run.status });
    }
  }
  const now = Date.now();
  const failedLast = (provider: Provider, syncStatus: SyncStatus) =>
    syncStatus === 'FAILED' || lastRun.get(provider)?.status === 'FAILED';
  const due = accounts.filter(({ provider, syncStatus }) => {
    const minimumWait = failedLast(provider, syncStatus) ? FAILED_SYNC_COOLDOWN : wait(provider);
    return now - (lastRun.get(provider)?.startedAt ?? 0) >= minimumWait;
  });
  // Comme la tournée horaire : la synchronisation complète de Steam ne sert qu'au premier
  // import, et à reprendre un compte en échec.
  const started = await Promise.all(
    due.map(({ provider, syncStatus, lastSyncedAt }) =>
      enqueueSync(
        userId,
        provider,
        quiet,
        false,
        provider === 'STEAM' && lastSyncedAt !== null && !failedLast(provider, syncStatus),
      ),
    ),
  );
  return started.filter(Boolean).length;
}

/**
 * Tous les délais de synchronisation complète, au même endroit. Steam n'en a pas besoin à la
 * visite : le suivi en direct (live.ts) relit toutes les 10 s le jeu en cours, rattrape à
 * l'arrivée les jeux dont le nombre de succès a bougé, et chacun passe chaque jour par la même
 * tournée. Les autres plateformes n'ont pas ce suivi : une visite les relit toutes les
 * 15 minutes, et le balayage horaire les rattrape une fois par jour.
 */
export const SYNC_DELAYS = {
  /** Le bouton du joueur, global ou par compte. */
  manual: 2 * 60 * 1000,
  /** Une visite, pour les plateformes sans suivi en direct. */
  visit: 15 * 60 * 1000,
} as const;
const visitInterval = (provider: Provider) =>
  provider === 'STEAM' ? Number.POSITIVE_INFINITY : SYNC_DELAYS.visit;

const AUTO_CHECK = 60_000;
const SITE_CHECK = 10 * 60 * 1000;
/**
 * Les synchronisations d'une visite partent après la page : lancées avec elle, elles prenaient
 * les connexions et le processeur de la page même qui les déclenchait (4,2 s le 21/12, contre
 * 0,6 s une fois parties).
 */
const VISIT_DELAY = 8_000;

/** À chaque visite, sans la ralentir : au plus une vérification par minute et par joueur. */
export function autoRefresh(userId: string) {
  if (!rateLimit(`rafraichissement:${userId}`, 1, AUTO_CHECK)) return;
  const siteCheck = rateLimit(`succes-site:${userId}`, 1, SITE_CHECK);
  setTimeout(() => {
    if (siteCheck) {
      void backgroundWork('Succès du site', () => reviewSiteAchievements(userId), -1);
    }
    void refreshAccounts(userId, visitInterval, true).catch((cause) =>
      log.error('Rafraîchissement :', cause),
    );
  }, VISIT_DELAY).unref();
}
