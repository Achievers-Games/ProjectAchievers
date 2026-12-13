type Entry = {
  expires: number;
  value: Promise<unknown>;
  /** La relecture en cours, pendant que l'ancienne valeur reste servie. */
  refreshing?: Promise<unknown>;
};

/**
 * Petit cache de lectures publiques : une seule requête en vol par clé, vingt-quatre clés au plus.
 *
 * Une valeur expirée, ou périmée après une synchronisation (`markStale`), reste servie pendant
 * qu'une seule relecture tourne en arrière-plan : aucun visiteur n'attend le calcul du podium.
 * Les synchronisations tournent sans arrêt ; quand elles vidaient le cache, presque chaque visite
 * de l'accueil relisait tous les succès débloqués du site.
 */
export class PublicCache {
  private entries = new Map<string, Entry>();

  constructor(
    private readonly maximum = 24,
    private readonly now = Date.now,
  ) {}

  read<T>(key: string, load: () => Promise<T>, ttl = 15_000): Promise<T> {
    const cached = this.entries.get(key);
    if (cached && cached.expires > this.now()) return cached.value as Promise<T>;
    // `expires` n'est fini qu'une fois la valeur arrivée : elle se sert pendant la relecture.
    if (cached && cached.expires !== Infinity) {
      this.refresh(key, cached, load, ttl);
      return cached.value as Promise<T>;
    }
    const value = Promise.resolve().then(load);
    const entry: Entry = { expires: Infinity, value };
    this.entries.delete(key);
    this.entries.set(key, entry);
    while (this.entries.size > this.maximum) this.entries.delete(this.entries.keys().next().value!);
    entry.value.then(
      () => {
        entry.expires = this.now() + ttl;
      },
      () => {
        if (this.entries.get(key) === entry) this.entries.delete(key);
      },
    );
    return value;
  }

  private refresh(key: string, entry: Entry, load: () => Promise<unknown>, ttl: number) {
    if (entry.refreshing) return;
    const refreshing = Promise.resolve().then(load);
    entry.refreshing = refreshing;
    refreshing.then(
      () => {
        if (entry.refreshing !== refreshing) return;
        entry.refreshing = undefined;
        // Un `clear` pendant la relecture l'a rendue caduque.
        if (this.entries.get(key) !== entry) return;
        entry.value = refreshing;
        entry.expires = this.now() + ttl;
      },
      () => {
        // L'ancienne valeur reste servie ; la lecture suivante retentera.
        if (entry.refreshing === refreshing) entry.refreshing = undefined;
      },
    );
  }

  /**
   * Des données ont changé : la prochaine lecture relance la requête sans l'attendre. Une relecture
   * déjà en vol a pu lire l'état d'avant : son résultat est écarté au profit d'une nouvelle.
   */
  markStale() {
    for (const [key, entry] of this.entries) {
      // Une première lecture encore en vol n'a rien d'ancien à servir : la suivante repart de zéro.
      if (entry.expires === Infinity) this.entries.delete(key);
      else entry.expires = 0;
      entry.refreshing = undefined;
    }
  }

  /** Un joueur vient de changer des données publiques : sa page suivante les relit. */
  clear() {
    this.entries.clear();
  }
}

export const publicCache = new PublicCache();
export const invalidatePublicCache = () => publicCache.clear();
/**
 * Après une synchronisation, un suivi en direct ou l'écriture d'un joueur : l'ancienne valeur reste
 * servie le temps de la relire.
 */
export const refreshPublicCache = () => publicCache.markStale();
