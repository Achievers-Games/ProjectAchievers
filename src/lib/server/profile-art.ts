/** Règles d'apparence partagées par le profil, l'accueil et les exports, sans requête SQL. */
import { gameArt } from '#lib/art';

export interface BannerGame {
  name: string;
  slug: string;
  images: string[];
  completion: number | null;
  /** La première image est faite pour un écran entier : elle peut couvrir toute la page. */
  cover: boolean;
}

/** Les grandes images d'un jeu, lues sur la boutique Steam. */
export interface GameArt {
  /** Le fond de sa page boutique, ou une capture : pour un fond plein écran. */
  artUrl?: string | null;
  /** Sa grande image de bibliothèque, un bandeau sans logo : pour une bannière. */
  heroUrl?: string | null;
}

/**
 * Les images d'un jeu, la meilleure devant, les autres en secours si elle manque. Une bannière
 * (en-tête du profil, carte de joueur, carrousel) prend le bandeau de bibliothèque ; un fond de
 * page prend le fond de la page boutique, composé pour passer derrière du texte.
 */
export const toBanner = (
  game: { name: string; slug: string; headerUrl: string; completion?: number | null } & GameArt,
  use: 'banner' | 'background' = 'banner',
): BannerGame => {
  const fallback = gameArt(game.headerUrl);
  const best = use === 'banner' ? [game.heroUrl, game.artUrl] : [game.artUrl, game.heroUrl];
  const images = [...new Set([...best.filter((url): url is string => Boolean(url)), ...fallback])];
  return {
    name: game.name,
    slug: game.slug,
    images,
    completion: game.completion ?? null,
    cover: use === 'background' && Boolean(game.artUrl),
  };
};

interface ChosenGame {
  name: string;
  slug: string;
  headerUrl: string | null;
  artUrl: string | null;
  heroUrl: string | null;
  platform: string;
  adultOnly: boolean;
  players: unknown[];
}

/** Un jeu choisi pour habiller le profil, avec de quoi vérifier que le joueur l'a toujours. */
export const chosenGameSelect = (handle: string) =>
  ({
    select: {
      name: true,
      slug: true,
      headerUrl: true,
      artUrl: true,
      heroUrl: true,
      platform: true,
      adultOnly: true,
      // Un jeu masqué ou perdu depuis ne s'affiche plus.
      players: { where: { user: { handle }, hidden: false }, select: { gameId: true } },
    },
  }) as const;

export type ProfileBackground =
  | ({ kind: 'game' } & ReturnType<typeof toBanner>)
  | { kind: 'steam'; images: string[]; motion: string | null };

/** Ce que le joueur a choisi pour une image de son profil : le fond, ou la bannière. */
export interface ArtChoice {
  off: boolean;
  steam: boolean;
  game: ChosenGame | null;
}

export type SteamArt = { backgroundUrl: string | null; backgroundMotionUrl: string | null } | null;

/**
 * Une image du profil, dans l'ordre : le fond équipé sur Steam si le joueur l'a voulu et que
 * Steam en donne un ; le jeu choisi, s'il l'a toujours et que le visiteur peut le voir ; sinon
 * la première carte de la vitrine. Rien si le joueur l'a retirée.
 */
export function profileArt(
  choice: ArtChoice,
  steam: SteamArt,
  showcase: ({ name: string; slug: string; headerUrl: string | null } & GameArt)[],
  showAdult: boolean,
  use: 'banner' | 'background',
): ProfileBackground | null {
  if (choice.off) return null;
  if (choice.steam && steam?.backgroundUrl) {
    return { kind: 'steam', images: [steam.backgroundUrl], motion: steam.backgroundMotionUrl };
  }
  const chosen = choice.game;
  // Sans capture ni bandeau Steam, le jeu choisi n'aurait qu'une icône de trophée à étirer.
  const large = chosen
    ? Boolean(chosen.artUrl || chosen.heroUrl) || chosen.platform === 'STEAM'
    : false;
  const usable =
    chosen?.headerUrl && large && chosen.players.length > 0 && (showAdult || !chosen.adultOnly)
      ? chosen
      : showcase.find((card) => card.headerUrl);
  return usable?.headerUrl
    ? { kind: 'game', ...toBanner({ ...usable, headerUrl: usable.headerUrl }, use) }
    : null;
}

/**
 * Une tuile par jeu : la version déjà choisie si elle en fait partie, sinon celle de Steam, qui a
 * une grande image ; à défaut, la première lue.
 */
export function onePerFamily<T extends { id: string; platform: string; familyKey: string | null }>(
  games: T[],
  chosenId: string | null,
) {
  const kept = new Map<string, T>();
  for (const game of games) {
    const family = game.familyKey ?? game.id;
    const current = kept.get(family);
    const better =
      !current ||
      game.id === chosenId ||
      (current.id !== chosenId && current.platform !== 'STEAM' && game.platform === 'STEAM');
    if (better) kept.set(family, game);
  }
  return [...kept.values()];
}
