import { PgBoss } from 'pg-boss';
import { env } from '../env';
import { globals } from '../globals';
import { logger } from '#lib/logger';

export const SYNC_QUEUE = 'sync-account';
export const SWEEP_QUEUE = 'sync-sweep';
export const CONTENT_QUEUE = 'content-rating';
/** Les nouveaux succès des joueurs reliés, envoyés aux sites partenaires. */
export const WEBHOOK_QUEUE = 'partner-webhooks';
/** Six heures, en secondes : assez pour le plus gros import, loin du plafond de 24 h de pg-boss. */
export const JOB_EXPIRATION = 6 * 60 * 60;

const log = logger('Synchronisation');

export function boss(): Promise<PgBoss> {
  if (globals.paBoss) return globals.paBoss;
  const starting = (async () => {
    const instance = new PgBoss(env().DATABASE_URL);
    instance.on('error', (error) => log.error('pg-boss :', error));
    try {
      await instance.start();
      // pg-boss abandonne une tâche après 15 minutes par défaut, puis la rejoue : un premier import
      // sur le NAS dure bien plus longtemps et repartait alors de zéro. Les files déjà créées
      // gardent leurs anciens réglages, d'où la mise à jour après la création.
      for (const name of [SYNC_QUEUE, SWEEP_QUEUE, CONTENT_QUEUE, WEBHOOK_QUEUE]) {
        // Une synchronisation interrompue par un arrêt du serveur mérite un second essai ;
        // l'entretien, lui, revient de toute façon à l'heure suivante.
        const options = {
          expireInSeconds: JOB_EXPIRATION,
          retryLimit: name === SYNC_QUEUE ? 1 : 0,
        };
        await instance.createQueue(name, options);
        await instance.updateQueue(name, options);
      }
      return instance;
    } catch (cause) {
      await instance
        .stop({ graceful: false, timeout: 5_000 })
        .catch((error) => log.error('Arrêt pg-boss :', error));
      throw cause;
    }
  })();
  globals.paBoss = starting;
  void starting.catch(() => {
    if (globals.paBoss === starting) delete globals.paBoss;
  });
  return starting;
}

/** Rend les tâches en cours à la file avant l'arrêt : elles repartiront au prochain démarrage. */
export async function stopWorkers() {
  const pending = globals.paBoss;
  const instance = await pending?.catch(() => undefined);
  await instance?.stop({ graceful: false, timeout: 5_000 });
  if (globals.paBoss === pending) delete globals.paBoss;
}
