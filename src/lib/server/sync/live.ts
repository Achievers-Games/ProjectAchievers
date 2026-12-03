import { db } from '../db';
import { WorkScheduler } from '../workload';
import { globals } from '../globals';
import { logger } from '#lib/logger';
import { applyAccountLook } from '../accounts';
import { availableProviders } from '../providers';
import { fetchSteamLook, fetchSteamSummaries, type SteamSummary } from '../providers/steam';
import { connectedUsers, visibleUsers } from './events';
import { runLiveGame } from './live-game';
import { mapLimit } from './errors';
import { importUnknown, catchUp, clearRequestedGames, pruneRequestedGames } from './steam-catchup';
import { accountSelect, refreshLook, type SteamAccount } from './steam-look';
import { recheckBlockedSteam } from './steam-audit';

// Façade publique conservée pour les routes et les tâches de fond.
export { checkSteamPrivacy, afterSteamSync } from './steam-privacy';
export { steamDailyPass } from './steam-catchup';
export { recheckBlockedSteam, auditSteamHistory } from './steam-audit';

/**
 * Steam n'envoie aucune notification : le site va voir, le moins souvent possible.
 * - toutes les 10 s, pour tout joueur qui a une page ouverte, même en arrière-plan (il joue
 *   souvent ainsi) : le jeu en cours et l'avatar, d'un seul appel pour 100 joueurs. Un avatar
 *   changé fait relire l'avatar animé et le cadre ; un jeu inconnu entre aussitôt au profil ;
 * - à l'arrivée sur le site : les succès tombés pendant l'absence, ou le retour du temps de jeu
 *   public, et l'apparence ;
 * - toutes les 5 min, si la page est visible : le cadre, que l'avatar ne trahit pas.
 * Une fois par jour, chacun passe par la même tournée, plus la bibliothèque, pour un jeu acheté
 * sans être lancé (`steamDailyPass`) ; le bouton lance la même. La synchronisation complète ne
 * part qu'à la liaison, ou pour reprendre un compte en échec.
 */

const INTERVAL = 10_000;
const MINUTE = 60_000;
/** Un retour après cette absence est une arrivée : le rattrapage repart. */
const ARRIVAL_GAP = 10 * MINUTE;
const LOOK_EVERY = 5 * MINUTE;

const LIVE_CONCURRENCY = 2;
const log = logger('Succès en direct');
// Les imports complets peuvent occuper le budget général pendant plusieurs minutes.
// Elle tourne toutes les 10 s : son journal ne s'écrit qu'avec LOG_LEVEL=debug.
const liveWork = new WorkScheduler(1, 'debug');

/** Le dernier jeu vu : il est relu une dernière fois après sa fermeture. */
const lastGames = new Map<string, string>();
/** Le dernier passage où chaque joueur était sur le site. */
const lastPresent = new Map<string, number>();
/** Les succès d'un joueur absent qui joue : lus au plus toutes les 5 minutes, quota oblige. */
const ABSENT_READ_EVERY = 5 * MINUTE;
/** Le jeu en cours de chaque joueur absent : relu une dernière fois à sa fermeture. */
const absentGames = new Map<string, string>();
/** La dernière lecture des succès de chaque joueur absent. */
const absentReads = new Map<string, number>();
/** La dernière lecture du cadre, par joueur. */
const lastLook = new Map<string, number>();

/**
 * Le jeu tourne en ce moment : c'est son dernier lancement. Au plus une écriture par minute et
 * par jeu, comme `liveCheckedAt`.
 */
async function notePlaying(userId: string, appId: string, now: number) {
  await db.userGame.updateMany({
    where: {
      userId,
      game: { platform: 'STEAM', platformGameId: appId },
      OR: [{ lastPlayedAt: null }, { lastPlayedAt: { lt: new Date(now - MINUTE) } }],
    },
    data: { lastPlayedAt: new Date(now) },
  });
}

export async function checkLiveGames() {
  const userIds = connectedUsers();
  const visible = new Set(visibleUsers());
  const accounts: SteamAccount[] = userIds.length
    ? await db.linkedAccount.findMany({
        where: {
          provider: 'STEAM',
          userId: { in: userIds },
          syncStatus: { notIn: ['QUEUED', 'SYNCING'] },
        },
        select: accountSelect,
      })
    : [];

  // Les joueurs absents passent dans le même appel : Steam ne donne plus la date du dernier
  // lancement, seul le jeu en cours la révèle. Pour eux, rien d'autre n'est lu.
  const absent = await db.linkedAccount.findMany({
    where: {
      provider: 'STEAM',
      userId: { notIn: userIds },
      syncStatus: { notIn: ['QUEUED', 'SYNCING'] },
    },
    select: { userId: true, providerUserId: true },
  });

  // Un seul appel pour 100 joueurs, partagé avec la page « jeu en cours » des profils.
  const playing = new Map<string, string>();
  const steamIds = [...accounts, ...absent].map((account) => account.providerUserId);
  const summaries = steamIds.length
    ? await fetchSteamSummaries(steamIds)
    : new Map<string, SteamSummary>();
  const now = Date.now();
  // Ce que le joueur voit dans `/compte` : au plus une écriture par minute et par compte.
  const checkedIds = accounts
    .filter((account) => summaries.has(account.providerUserId))
    .map((account) => account.id);
  if (checkedIds.length) {
    await db.linkedAccount.updateMany({
      where: {
        id: { in: checkedIds },
        OR: [{ liveCheckedAt: null }, { liveCheckedAt: { lt: new Date(now - MINUTE) } }],
      },
      data: { liveCheckedAt: new Date(now) },
    });
  }
  for (const account of accounts) {
    const summary = summaries.get(account.providerUserId);
    if (summary?.gameId) playing.set(account.providerUserId, summary.gameId);
    if (summary?.avatarUrl && summary.avatarUrl !== account.avatarUrl) {
      // Équiper un avatar animé change aussi l'avatar fixe : c'est le signal de relire les deux.
      const look = await fetchSteamLook(account.providerUserId);
      const { avatarMotionUrl, frameUrl, frameMotionUrl } = account;
      await applyAccountLook(
        account,
        look ?? { avatarMotionUrl, frameUrl, frameMotionUrl },
        summary.avatarUrl,
      ).catch((cause) => log.error('Avatar Steam :', cause));
      account.avatarUrl = summary.avatarUrl;
      if (look) Object.assign(account, look);
      lastLook.set(account.userId, now);
    }
  }

  // Une réponse absente n'est pas une fermeture de jeu : attendre une réponse réelle de Steam.
  const checks = accounts
    .filter((account) => summaries.has(account.providerUserId))
    .map((account) => ({
      account,
      appId: playing.get(account.providerUserId) ?? lastGames.get(account.providerUserId),
    }));
  // Vérifier les jeux actifs avant tout le reste.
  await mapLimit(checks, LIVE_CONCURRENCY, async ({ account, appId }) => {
    if (!appId) return;
    const { userId, providerUserId: steamId } = account;
    try {
      const gained = await runLiveGame(userId, steamId, appId);
      if (gained === null) await importUnknown(userId, steamId, [{ appid: Number(appId) }]);
      if (playing.has(steamId)) await notePlaying(userId, appId, now);
    } catch (cause) {
      log.error(cause);
    }
  });

  const presentSteamIds = new Set(accounts.map((account) => account.providerUserId));
  for (const steamId of lastGames.keys()) {
    if (!presentSteamIds.has(steamId) || summaries.has(steamId)) lastGames.delete(steamId);
  }
  for (const [steamId, appId] of playing) lastGames.set(steamId, appId);

  // Un joueur absent qui joue : son jeu est daté à la minute près, pour le rail de ses amis, et
  // ses succès arrivent comme ceux d'un joueur présent, mais lus toutes les 5 minutes au plus
  // (le quota Steam est partagé par tout le site), plus une dernière fois quand il ferme le jeu.
  const stillPlaying = new Map<string, string>();
  await mapLimit(absent, LIVE_CONCURRENCY, async ({ userId, providerUserId: steamId }) => {
    const summary = summaries.get(steamId);
    if (!summary) {
      const previous = absentGames.get(steamId);
      if (previous) stillPlaying.set(steamId, previous);
      return;
    }
    const current = summary.gameId;
    const closed = current ? undefined : absentGames.get(steamId);
    const appId = current ?? closed;
    if (!appId) return;
    if (current) stillPlaying.set(steamId, current);
    try {
      if (current) await notePlaying(userId, current, now);
      if (!closed && now - (absentReads.get(userId) ?? 0) < ABSENT_READ_EVERY) return;
      absentReads.set(userId, now);
      const gained = await runLiveGame(userId, steamId, appId);
      // Un jeu pas encore dans sa bibliothèque : importé comme pour un joueur présent.
      if (gained === null) await importUnknown(userId, steamId, [{ appid: Number(appId) }]);
    } catch (cause) {
      log.error(cause);
    }
  });
  absentGames.clear();
  for (const [steamId, appId] of stillPlaying) absentGames.set(steamId, appId);
  for (const [userId, at] of absentReads) {
    if (now - at > ARRIVAL_GAP) absentReads.delete(userId);
  }

  await mapLimit(checks, LIVE_CONCURRENCY, async ({ account, appId }) => {
    const { userId } = account;
    const arrived = now - (lastPresent.get(userId) ?? 0) > ARRIVAL_GAP;
    lastPresent.set(userId, now);
    if (arrived) {
      lastLook.set(userId, now);
      await catchUp(account, appId);
    } else if (visible.has(userId) && now - (lastLook.get(userId) ?? 0) >= LOOK_EVERY) {
      // Le cadre ne change pas l'avatar : seule une lecture à part le voit.
      lastLook.set(userId, now);
      await refreshLook(account).catch((cause) => log.error('Apparence Steam :', cause));
    }
  });

  // Ses jeux bloqués ou en attente : une remise à zéro se voit dans les 30 s.
  await recheckBlockedSteam(accounts.map((account) => account.userId)).catch((cause) =>
    log.error('Jeux bloqués :', cause),
  );

  // Un joueur parti depuis longtemps ne laisse rien en mémoire : à son retour, tout repart.
  pruneRequestedGames(now);
  for (const [userId, at] of lastPresent) {
    if (now - at <= ARRIVAL_GAP) continue;
    lastPresent.delete(userId);
    lastLook.delete(userId);
    clearRequestedGames(userId);
  }
}

let checking = false;

/** Steam peut être lent : un passage ne commence jamais avant la fin du précédent. */
async function tick() {
  if (checking) return;
  checking = true;
  try {
    await liveWork.run('Steam en direct', checkLiveGames);
  } catch (cause) {
    log.error(cause);
  } finally {
    checking = false;
  }
}

export function startLiveGames() {
  if (globals.paLive || !availableProviders().STEAM) return;
  globals.paLive = setInterval(() => void tick(), INTERVAL);
  globals.paLive.unref();
}
