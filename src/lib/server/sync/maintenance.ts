import type { Provider, SyncStatus } from '#prisma';
import { logger } from '#lib/logger';
import { db } from '../db';
import { backgroundWork } from '../workload';
import { purgeAuthEvents } from '../auth-events';
import { warnStaleBackup } from '../backup-watch';
import { rewrapSecrets } from '../secret-rotation';
import { inferSiblingDlc } from '../dlc-siblings';
import { applyKnownFamilies, matchFamilies } from '../family';
import { syncCuratedGuides } from '../curated-guides';
import { announceSeason } from '../push';
import { warnPsnToken } from '../service-token';
import { flagProfaneClans } from '../social';
import { checkAllClans } from '../clan-achievements';
import { syncCardCatalogue } from '../card-catalogue';
import { grantMissingStarters } from '../shards';
import { backfillCompletionTimes } from '../completion-time';
import { reviewNewPlayers } from '../site-achievements';
import { nightlyScoreCheck } from '../score-counts';
import { fillGuideSteps } from '../guide-editions';
import { fillWowCatalog } from './blizzard-catalog';
import { refreshDiscordAccounts } from './discord';
import { fillHiddenDescriptions, refreshStaleSchemas, syncSteamGroups } from './steam-schema-tasks';
import { artGames, rateGames, tagGames } from './content';
import { SYNCERS } from './registry';
import { auditSteamHistory, recheckBlockedSteam } from './steam-audit';
import { steamDailyPass } from './steam-catchup';
import { enqueueSync } from './scheduling';

const log = logger('Synchronisation');

const STALE_AFTER = 24 * 60 * 60 * 1000;

const RUN_HISTORY = 30 * 24 * 60 * 60 * 1000;
const GUIDE_COPIES = 30 * 24 * 60 * 60 * 1000;
const MESSAGE_RETENTION = 365 * 24 * 60 * 60 * 1000;
const DELIVERED_EVENTS = 30 * 24 * 60 * 60 * 1000;
const RESOLVED_REPORTS = 180 * 24 * 60 * 60 * 1000;

/**
 * Découpe un entretien long en petits lots, chacun rendant le budget de fond : ces tâches
 * dorment entre deux appels aux plateformes, et un import demandé par un joueur attendait
 * sinon plusieurs minutes derrière elles. Un lot incomplet veut dire qu'il ne reste rien, ou
 * que la plateforme a dit stop.
 */
async function inSlices(
  name: string,
  slices: number,
  size: number,
  run: (limit: number) => Promise<number>,
) {
  for (let slice = 0; slice < slices; slice++) {
    if ((await backgroundWork(name, () => run(size), -1)) < size) return;
  }
}

/** Ce qui a fait son temps : chaque table a sa durée de conservation. */
async function purgeExpired(now: Date) {
  const before = (age: number) => ({ lt: new Date(now.getTime() - age) });
  await db.session.deleteMany({ where: { expiresAt: { lt: now } } });
  await db.psnVerification.deleteMany({ where: { expiresAt: { lt: now } } });
  await purgeAuthEvents(now);
  // Un jeton expiré ne sert plus à rien, même pour repérer un réemploi : il est refusé à sa date.
  await db.oAuthToken.deleteMany({ where: { expiresAt: before(STALE_AFTER) } });
  await db.partnerEvent.deleteMany({ where: { deliveredAt: before(DELIVERED_EVENTS) } });
  // Les signalements retenus restent : ils comptent pour un succès du site.
  await db.report.deleteMany({ where: { upheld: false, resolvedAt: before(RESOLVED_REPORTS) } });
  await db.syncRun.deleteMany({ where: { startedAt: before(RUN_HISTORY) } });
  // Une copie encore utile se refait à la visite suivante ; les autres ne servent plus.
  await db.guideHtml.deleteMany({ where: { createdAt: before(GUIDE_COPIES) } });
  await db.message.deleteMany({ where: { createdAt: before(MESSAGE_RETENTION) } });
}

/**
 * Les comptes que personne n'a synchronisés depuis un jour, les plus en retard d'abord.
 * Un échec ne touche pas `lastSyncedAt` : sans ce garde-fou, un profil privé repartait à chaque
 * heure, sans fin. Un compte en échec n'est relancé d'ici qu'une fois par jour. Le filtre est
 * fait par la base : écartés après coup, les échecs occupaient des places du lot, et un compte
 * au-delà des 500 premiers pouvait n'être jamais relu.
 */
export function staleAccounts(now: Date, limit = 500) {
  const stale = new Date(now.getTime() - STALE_AFTER);
  const providers = Object.keys(SYNCERS);
  return db.$queryRaw<
    {
      userId: string;
      provider: Provider;
      syncStatus: SyncStatus;
      lastSyncedAt: Date | null;
    }[]
  >`
    SELECT la."userId", la.provider, la."syncStatus", la."lastSyncedAt"
    FROM "LinkedAccount" la
    WHERE la.provider::text = ANY(${providers}::text[])
      AND la."syncStatus" IN ('IDLE', 'COMPLETED', 'FAILED')
      AND (la."lastSyncedAt" IS NULL OR la."lastSyncedAt" < ${stale})
      AND NOT (
        la."syncStatus" = 'FAILED' AND EXISTS (
          SELECT 1 FROM "SyncRun" r
          WHERE r."userId" = la."userId" AND r.provider = la.provider AND r."startedAt" >= ${stale}
        )
      )
    ORDER BY la."lastSyncedAt" ASC NULLS FIRST
    LIMIT ${limit}`;
}

/** Relit les comptes que personne n'a synchronisés depuis un jour. */
async function requeueStaleAccounts(now: Date) {
  for (const account of await staleAccounts(now)) {
    // Steam a sa tournée légère, la même que pour un joueur présent : la synchronisation
    // complète ne sert qu'au premier import, et à reprendre un compte en échec.
    if (account.provider === 'STEAM' && account.lastSyncedAt && account.syncStatus !== 'FAILED') {
      await steamPass(account.userId);
      continue;
    }
    // Personne n'a rien demandé : pas de relecture forcée, ni de message sans nouveauté.
    await enqueueSync(account.userId, account.provider, true, true);
  }
}

/** Un échec est journalisé : le compte repassera le lendemain. */
async function steamPass(userId: string) {
  try {
    await backgroundWork('Tournée Steam', () => steamDailyPass(userId), 0);
    await db.linkedAccount.updateMany({
      where: { userId, provider: 'STEAM' },
      data: { lastSyncedAt: new Date() },
    });
  } catch (cause) {
    log.error('Tournée Steam :', cause);
  }
}

/**
 * L'entretien horaire, dans l'ordre. Chaque tâche rend le budget de fond en finissant, et son
 * échec est journalisé sans arrêter les suivantes. Celles qui s'exécutent hors budget le gèrent
 * elles-mêmes (le balayage de la boutique le rend à chaque page) ou ne font qu'une lecture.
 */
const MAINTENANCE: { label: string; run: () => Promise<unknown>; budget?: false }[] = [
  { label: 'Succès du site', run: () => reviewNewPlayers() },
  { label: 'Annonce', run: () => announceSeason() },
  { label: 'Jeton PSN', run: () => warnPsnToken() },
  { label: 'Sauvegarde', run: () => warnStaleBackup(), budget: false },
  { label: 'Chiffrement', run: () => rewrapSecrets(), budget: false },
  { label: 'Points par jeu', run: () => nightlyScoreCheck() },
  { label: 'Cases des guides', run: () => fillGuideSteps() },
  { label: 'Noms de clan', run: () => flagProfaneClans() },
  // Le catalogue des cartes suit le code : un jeu ajouté au dépôt entre dans les boosters.
  { label: 'Catalogue de cartes', run: () => syncCardCatalogue(), budget: false },
  { label: 'Succès de clan', run: () => checkAllClans() },
  // Les 100 % d'avant la collecte des mesures, et ceux d'une lecture sans relevé de temps.
  { label: 'Temps du 100 %', run: () => backfillCompletionTimes() },
  {
    label: "Capital d'éclats",
    // Les joueurs inscrits avant les éclats reçoivent leur capital de départ, 50 à la fois.
    run: () => inSlices("Capital d'éclats", 5, 50, (limit) => grantMissingStarters(limit)),
    budget: false,
  },
  {
    label: 'Discord',
    run: () => inSlices('Discord', 5, 20, (limit) => refreshDiscordAccounts(undefined, limit)),
    budget: false,
  },
  {
    label: 'Succès cachés',
    // Le nombre rendu est celui des jeux complétés : un lot qui n'apporte rien arrête la série.
    run: () => inSlices('Succès cachés', 3, 1, () => fillHiddenDescriptions(20)),
    budget: false,
  },
  {
    label: 'Listes Steam',
    // Dix jeux par lot, trois lots par heure : 720 jeux par jour, de quoi relire chaque jeu
    // possédé au moins une fois par semaine tant que le catalogue reste sous les 5 000 jeux.
    run: () => inSlices('Listes Steam', 3, 10, (limit) => refreshStaleSchemas(limit)),
    budget: false,
  },
  {
    label: 'Groupes Steam',
    // Une page par jeu, 120 par heure : tout le catalogue se range en une quinzaine d'heures, puis
    // seuls les nouveaux jeux restent.
    run: () => inSlices('Groupes Steam', 3, 40, (limit) => syncSteamGroups(limit)),
    budget: false,
  },
  { label: 'Catalogue WoW', run: () => fillWowCatalog() },
  { label: 'Familles connues', run: () => applyKnownFamilies() },
  { label: 'Familles', run: () => matchFamilies() },
  // Après les familles : les DLC se reprennent de la version PlayStation du même jeu.
  { label: 'DLC PlayStation', run: () => inferSiblingDlc() },
  // Après les familles : un jeu apparu ou rattaché depuis le démarrage reçoit les guides officiels.
  { label: 'Guides officiels', run: () => syncCuratedGuides() },
];

export async function sweep() {
  const now = new Date();
  await purgeExpired(now);
  await requeueStaleAccounts(now);
  for (const { label, run, budget } of MAINTENANCE) {
    await (budget === false ? run() : backgroundWork(label, run, -1)).catch((cause) =>
      log.error(`${label} :`, cause),
    );
  }
}

/** Entretien du catalogue toutes les cinq minutes, par lots qui rendent le budget de fond. */
export async function maintainContent() {
  await backgroundWork('Contrôle rétroactif Steam', () => auditSteamHistory(), 0);
  // Les joueurs absents aussi : un jeu remis à zéro sans revenir sur le site se débloque.
  await backgroundWork('Jeux Steam bloqués', () => recheckBlockedSteam(), 0);
  await inSlices('Classification des jeux', 15, 10, (limit) => rateGames(limit));
  await inSlices('Genres des jeux', 10, 30, (limit) => tagGames(limit));
  await inSlices('Images des jeux Steam', 20, 50, (limit) => artGames(limit, undefined, 'steam'));
  await inSlices('Images des jeux de console', 5, 20, (limit) =>
    artGames(limit, undefined, 'consoles'),
  );
}
