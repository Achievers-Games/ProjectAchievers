import { writable } from 'svelte/store';
import type { Provider } from '#prisma';
import type { Reward } from '#lib/collection';
import type { SyncEvent } from '#lib/server/sync/events';

// Les mêmes formes que ce que le serveur envoie dans le flux : une seule définition, effacée à la
// compilation, donc aucun code serveur n'arrive dans le navigateur.
export type { UnlockPop } from '#lib/server/sync/events';
export type SyncProgress = SyncEvent;

export const syncState = writable<Partial<Record<Provider, SyncProgress>>>({});

/**
 * Le dernier échec d'un compte. Un événement du direct est plus récent que la page : une
 * synchronisation relancée efface donc l'échec affiché, même s'il est encore enregistré.
 */
export const latestSyncError = (
  live: SyncProgress | undefined,
  stored: string | null | undefined,
) => (live ? (live.error ?? null) : (stored ?? null));

interface PendingRewards {
  cards: Reward[];
  /** Cartes obtenues en plus de celles envoyées par le serveur. */
  more: number;
}

export const NO_REWARDS: PendingRewards = { cards: [], more: 0 };

/** Cartes à révéler. */
export const rewards = writable<PendingRewards>(NO_REWARDS);

/**
 * Ajoute des cartes à révéler. Une carte peut arriver deux fois (en direct, puis au retour du
 * joueur avant qu'il l'ait vue) : elle ne se révèle qu'une fois.
 */
export function addRewards(cards: Reward[], more = 0) {
  rewards.update((pending) => {
    const known = new Set(pending.cards.map((card) => card.game.slug));
    const fresh = cards.filter((card) => !known.has(card.game.slug));
    return { cards: [...pending.cards, ...fresh], more: pending.more + more };
  });
}

const PENDING_KEY = 'pa_cartes';

/** Garde les cartes à révéler le temps de l'onglet : un rechargement ne doit pas les perdre. */
export function persistRewards() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null');
    if (Array.isArray(saved?.cards)) rewards.set(saved as PendingRewards);
  } catch {
    // Stockage indisponible : la révélation fonctionne quand même.
  }
  return rewards.subscribe((pending) => {
    try {
      if (pending.cards.length) sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
      else sessionStorage.removeItem(PENDING_KEY);
    } catch {
      // Stockage indisponible.
    }
  });
}
