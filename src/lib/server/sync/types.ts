import type { Game, LinkedAccount, Provider } from '#prisma';

export type UnlockedGame = Pick<
  Game,
  'id' | 'name' | 'slug' | 'platform' | 'adultOnly' | 'contentCheckedAt'
>;

export interface SyncContext {
  userId: string;
  account: LinkedAccount;
  yieldSlot?: () => Promise<void>;
  report: (processed: number, total: number, game: string) => void;
  onUnlocked: (game: UnlockedGame, count: number) => void;
}

export type ProviderSync = (
  context: SyncContext,
) => Promise<{ games: number; achievements: number }>;

export interface SyncJob {
  userId: string;
  provider: Provider;
  /** Lancée sans que le joueur ne demande rien : pas de message s'il n'y a rien à annoncer. */
  quiet?: boolean;
  /** Rattrapage horaire d'un joueur absent : il cède le pas à ceux qui sont sur le site. */
  background?: boolean;
  /**
   * Compte Steam déjà importé : la tournée quotidienne remplace la relecture de la bibliothèque.
   * Mesuré sur le NAS : un bouton relisait plus de 99 % de jeux inchangés, en une à trois minutes.
   */
  light?: boolean;
}
