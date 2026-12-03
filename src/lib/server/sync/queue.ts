import { logger } from '#lib/logger';
import { db } from '../db';
import { env } from '../env';
import { backgroundWork } from '../workload';
import { fillFamilies, applyKnownFamilies, matchFamilies } from '../family';
import { deliverPartnerWebhooks } from '../partner-webhooks';
import { fillGameTiers } from './store';
import { boss, SYNC_QUEUE, SWEEP_QUEUE, CONTENT_QUEUE, WEBHOOK_QUEUE } from './broker';
import { maintainContent, sweep } from './maintenance';
import { runSync } from './runner';
import type { SyncJob } from './types';

// Façade publique : les appels existants conservent leurs imports.
export { enqueueSync, refreshAccounts, autoRefresh, SYNC_DELAYS } from './scheduling';
export { runSync } from './runner';
export { runLiveGame } from './live-game';
export { staleAccounts } from './maintenance';
export { stopWorkers } from './broker';

const log = logger('Synchronisation');

/** Démarre le traitement des synchronisations dans le processus du site. */
export async function startWorkers() {
  const instance = await boss();
  await fillFamilies();
  await applyKnownFamilies().catch((cause) => log.error('Familles connues :', cause));
  await matchFamilies().catch((cause) => log.error('Familles :', cause));
  await fillGameTiers();

  // Un arrêt brutal peut laisser des comptes bloqués en cours de synchronisation.
  await db.linkedAccount.updateMany({
    where: { syncStatus: { in: ['QUEUED', 'SYNCING'] } },
    data: { syncStatus: 'IDLE' },
  });
  await db.syncRun.updateMany({
    where: { status: 'SYNCING' },
    data: { status: 'FAILED', error: 'sync_failed_retry', finishedAt: new Date() },
  });

  await instance.work<SyncJob>(
    SYNC_QUEUE,
    // Garde des comptes prêts à reprendre le créneau rendu entre deux lots.
    { localConcurrency: env().SYNC_CONCURRENCY + 2 },
    async (jobs) => {
      for (const job of jobs) await runSync(job.data);
    },
  );
  await instance.work(SWEEP_QUEUE, async () => sweep());
  await instance.schedule(SWEEP_QUEUE, '0 * * * *');
  await instance.work(CONTENT_QUEUE, maintainContent);
  await instance.schedule(CONTENT_QUEUE, '*/5 * * * *');
  // File indépendante, mais le même budget de fond protège la mémoire du NAS.
  await instance.work(WEBHOOK_QUEUE, async () =>
    backgroundWork('Webhooks partenaires', () => deliverPartnerWebhooks(), -1),
  );
  await instance.schedule(WEBHOOK_QUEUE, '* * * * *');
}
