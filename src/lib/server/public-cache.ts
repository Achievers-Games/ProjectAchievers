type Entry = {
  expires: number;
  value: Promise<unknown>;
  /** La relecture en cours, pendant que l'ancienne valeur reste servie. */
  refreshing?: Promise<unknown>;
  /** Les données ont changé pendant une lecture : sa valeur sera relue dès son arrivée. */
  outdated?: boolean;
  /** Avant cet instant, une écriture ne fait pas relire la valeur (`minAge`). */
  floor?: number;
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

  /**
   * `minAge` : un calcul lourd n'est pas relancé par chaque écriture du site, seulement quand sa
   * valeur a au moins cet âge. Le podium (2,4 s) était relu 89 fois en 1 h 40 le 21/12.
   */
  read<T>(key: string, load: () => Promise<T>, ttl = 15_000, minAge = 0): Promise<T> {
    const cached = this.entries.get(key);
    if (cached && cached.expires > this.now()) return cached.value as Promise<T>;
    // `expires` n'est fini qu'une fois la valeur arrivée : elle se sert pendant la relecture.
    if (cached && cached.expires !== Infinity) {
      this.refresh(key, cached, load, ttl, minAge);
      return cached.value as Promise<T>;
    }
    const value = Promise.resolve().then(load);
    const entry: Entry = { expires: Infinity, value };
    this.entries.delete(key);
    this.entries.set(key, entry);
    while (this.entries.size > this.maximum) this.entries.delete(this.entries.keys().next().value!);
    entry.value.then(
      () => {
        entry.expires = entry.outdated ? 0 : this.now() + ttl;
        entry.floor = this.now() + minAge;
        entry.outdated = false;
      },
      () => {
        if (this.entries.get(key) === entry) this.entries.delete(key);
      },
    );
    return value;
  }

  private refresh(
    key: string,
    entry: Entry,
    load: () => Promise<unknown>,
    ttl: number,
    minAge: number,
  ) {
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
        entry.expires = entry.outdated ? 0 : this.now() + ttl;
        entry.floor = this.now() + minAge;
        entry.outdated = false;
      },
      () => {
        // L'ancienne valeur reste servie ; la lecture suivante retentera.
        if (entry.refreshing === refreshing) entry.refreshing = undefined;
      },
    );
  }

  /**
   * Des données ont changé : la prochaine lecture relance la requête sans l'attendre. Une lecture
   * déjà en vol a pu lire l'état d'avant : sa valeur est gardée, mais relue dès son arrivée.
   * L'écarter laissait l'ancienne valeur en place indéfiniment quand les écritures se suivent
   * plus vite que la lecture (le podium prend deux secondes).
   */
  markStale(prefix = '') {
    for (const [key, entry] of this.entries) {
      if (!key.startsWith(prefix)) continue;
      if (entry.expires === Infinity || entry.refreshing) entry.outdated = true;
      else entry.expires = Math.min(entry.expires, entry.floor ?? 0);
    }
  }

  /** Un joueur vient de changer des données publiques : sa page suivante les relit. */
  clear() {
    this.entries.clear();
  }

  /** Oublie les clés qui commencent ainsi : la lecture suivante attend une valeur neuve. */
  forget(prefix: string) {
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(prefix)) this.entries.delete(key);
    }
  }
}

export const publicCache = new PublicCache();

/**
 * Podium, saison, clans : plus d'une seconde chacun, relus au plus toutes les deux minutes sur
 * écriture, et toutes les cinq minutes sans écriture. Un vidage (`invalidatePublicCache`, après
 * une écriture de clan ou de compte) les relit toujours aussitôt.
 */
export const HEAVY_TTL = 5 * 60_000;
export const HEAVY_MIN_AGE = 2 * 60_000;

/**
 * Les calculs propres à un joueur connecté (score, jeux les plus rentables) : 0,7 s chacun sur le
 * NAS, refaits à chaque page (mesuré le 21/12 : l'accueil connecté à 0,9 s contre 0,2 s sans
 * compte). Ses propres écritures les effacent (`forgetPlayer`) ; celles des autres, qui ne bougent
 * que les raretés, les font relire en arrière-plan.
 */
export const playerCache = new PublicCache(256);
/** Un quart d'heure au plus : au-delà, la valeur est relue même sans aucune écriture. */
export const PLAYER_TTL = 15 * 60_000;
export const forgetPlayer = (userId: string) => playerCache.forget(`${userId}:`);
/**
 * Une synchronisation a trouvé du neuf : ses calculs restent servis le temps d'être relus en
 * arrière-plan. Les oublier faisait attendre l'accueil suivant (1 à 2 s le 21/12), puisque chaque
 * visite lance les synchronisations des autres plateformes.
 */
export const stalePlayer = (userId: string) => playerCache.markStale(`${userId}:`);

export const invalidatePublicCache = () => {
  publicCache.clear();
  playerCache.markStale();
};
/**
 * Après une synchronisation, un suivi en direct ou l'écriture d'un joueur : l'ancienne valeur reste
 * servie le temps de la relire.
 */
export const refreshPublicCache = () => {
  publicCache.markStale();
  playerCache.markStale();
};
