import { logger } from '#lib/logger';
import { psnNpsso } from './psn-npsso';
import { searchPsnProfiles, type PsnSuggestion } from './providers/psn';
import { rateLimit } from './rate-limit';

const WINDOW = 15 * 60_000;
const log = logger('Recherche PSN');

/**
 * La liste n'est qu'une aide : limite atteinte ou Sony en panne, elle reste vide et le joueur
 * peut toujours écrire son identifiant. Le plafond commun garde le compte de service du site
 * disponible pour la synchronisation des trophées.
 */
export async function searchPsnForLinking(userId: string, raw: string): Promise<PsnSuggestion[]> {
  const term = raw.trim();
  if (!psnNpsso() || !/^[a-zA-Z][a-zA-Z0-9_-]{2,15}$/.test(term)) return [];
  if (!rateLimit(`liste-psn:${userId}`, 40, WINDOW) || !rateLimit('liste-psn', 150, WINDOW))
    return [];
  try {
    return await searchPsnProfiles(term);
  } catch (cause) {
    log.error('Sony ne répond pas :', cause);
    return [];
  }
}
