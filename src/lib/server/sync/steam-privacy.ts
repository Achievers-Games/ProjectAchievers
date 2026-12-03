import { db } from '../db';
import { enqueueSync } from './scheduling';
import { steamPrivacy, steamVisibility, type SteamPrivacy } from './steam-http';

/** La fenêtre des jeux cachés demande toutes les 5 s : jamais plus d'un appel Steam par 4 s. */
const PRIVACY_EVERY = 4_000;
/** Les jeux qui servent à sonder Steam : assez pour en trouver un où le temps n'est pas nul. */
const PRIVACY_PROBE = 10;

/** La dernière réponse de Steam sur les jeux cachés, par joueur. */
const lastPrivacy = new Map<string, { at: number; fixed: boolean }>();
/** Steam réglé pendant une synchronisation : elle a pu lire la bibliothèque avant. */
const unhideAfterSync = new Set<string>();

/**
 * Steam montre-t-il de nouveau ce que la dernière synchronisation n'a pas pu lire ? Seuls quelques
 * jeux où le joueur a des succès sont demandés.
 */
async function privacyFixed(userId: string, steamId: string, issue: SteamPrivacy) {
  const probe = await db.userGame.findMany({
    where: { userId, unlockedCount: { gt: 0 }, game: { platform: 'STEAM' } },
    orderBy: { unlockedCount: 'desc' },
    take: PRIVACY_PROBE,
    select: { game: { select: { platformGameId: true } } },
  });
  const seen = await steamVisibility(
    steamId,
    probe.map((row) => Number(row.game.platformGameId)),
  ).catch(() => null);
  return !!seen && (issue === 'library' ? seen.library : seen.playtime);
}

/**
 * Un joueur à qui le site a dit que Steam lui cachait ses jeux part le régler, puis revient. Ses
 * jeux récents ne disent rien tant que c'est caché : à leur place, on regarde si Steam les montre
 * de nouveau, et la synchronisation complète repart aussitôt, avec les jeux qui manquaient.
 */
export async function resyncUnhidden(userId: string, steamId: string, issue: SteamPrivacy) {
  if (await privacyFixed(userId, steamId, issue)) await enqueueSync(userId, 'STEAM', true);
}

/**
 * La fenêtre « Il manque des jeux à ton profil » demande, tant qu'elle est ouverte, si le joueur a
 * réglé Steam : dès que Steam montre ce qui manquait, la synchronisation complète part.
 */
export async function checkSteamPrivacy(userId: string) {
  const account = await db.linkedAccount.findUnique({
    where: { userId_provider: { userId, provider: 'STEAM' } },
    select: { providerUserId: true, playtimeHidden: true, syncError: true },
  });
  const issue = account && steamPrivacy(account);
  // Plus rien de caché : une synchronisation l'a déjà constaté. Un retour au privé repartira de zéro.
  if (!issue) {
    lastPrivacy.delete(userId);
    return true;
  }

  const now = Date.now();
  const last = lastPrivacy.get(userId);
  if (last && now - last.at < PRIVACY_EVERY) return last.fixed;
  lastPrivacy.set(userId, { at: now, fixed: last?.fixed ?? false });

  const fixed = await privacyFixed(userId, account.providerUserId, issue);
  lastPrivacy.set(userId, { at: now, fixed });
  // Une synchronisation déjà en cours refuse la nouvelle : celle-ci partira dès sa fin.
  if (fixed && !last?.fixed && !(await enqueueSync(userId, 'STEAM'))) {
    unhideAfterSync.add(userId);
  }
  return fixed;
}

/**
 * Fin d'une synchronisation Steam. Si le joueur a réglé Steam pendant qu'elle tournait et qu'elle
 * a encore trouvé ses jeux cachés, une autre repart aussitôt.
 */
export async function afterSteamSync(userId: string) {
  if (!unhideAfterSync.delete(userId)) return;
  const account = await db.linkedAccount.findUnique({
    where: { userId_provider: { userId, provider: 'STEAM' } },
    select: { playtimeHidden: true, syncError: true },
  });
  if (account && steamPrivacy(account)) await enqueueSync(userId, 'STEAM');
}
