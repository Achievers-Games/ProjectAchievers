/**
 * Le catalogue des cartes animées, versionné avec le site : chaque jeu y déclare le dossier
 * d'atelier de ses trois éditions et une version. L'entretien le recopie en base (`CardFamily`,
 * `GameEdition`) ; la galerie de développement le lit directement. Un jeu n'entre dans le
 * catalogue qu'avec ses trois raretés.
 *
 * Les cartes publiées vivent hors de l'image du site, sous `/cartes/<dossier>/<version>/` :
 * une adresse n'est jamais réécrite, donc Cloudflare la garde en cache pour toujours. Retoucher
 * une carte, c'est publier la version suivante (`scripts/publish-cards.mjs`).
 */
import type { EditionKind } from '#prisma';
import data from './card-catalogue.json';

export interface CatalogueGame {
  name: string;
  /** Le jeu Steam qui donne la famille : ses versions sur les autres plateformes en héritent. */
  steamAppId: string;
  /** Un jeu désactivé reste dans les collections mais ne sort plus des boosters. */
  enabled: boolean;
  /** Version publiée des cartes du jeu : l'incrémenter avec chaque retouche publiée. */
  version: number;
  /** Le dossier d'atelier de chaque édition, sous `static/_proto/`. */
  editions: Record<EditionKind, string>;
  /** La mise à jour du jeu d'où vient l'illustration de base (« A Grim Doctrine »), si connue. */
  artwork?: string;
  /**
   * D'autres illustrations du même jeu. Chacune de leurs cartes compte au tirage comme une carte
   * de plus de sa rareté. Retirer une illustration du catalogue sort ses cartes des boosters ;
   * leurs propriétaires les gardent.
   */
  illustrations?: readonly CatalogueIllustration[];
}

/**
 * Une autre illustration du jeu, avec les raretés faites à partir d'elle. Steam change l'image
 * d'un jeu à chaque grande mise à jour : l'ancienne et la nouvelle donnent des cartes différentes.
 */
export interface CatalogueIllustration {
  /** Identifiant stable pour ce jeu (jamais `base`) : il désigne ses cartes en base. */
  id: string;
  /** Le nom officiel de la mise à jour : saison, extension ou personnage, sans traduction. */
  artwork: string;
  /** Sa propre version : la retoucher ne republie pas les autres cartes du jeu. */
  version: number;
  editions: Partial<Record<EditionKind, string>>;
}

export const CARD_CATALOGUE: readonly CatalogueGame[] = data.games as readonly CatalogueGame[];

/**
 * Un jeu en cours : ses premières raretés sont publiées pour être vérifiées en modération. Il ne
 * passe ni en base ni dans les boosters. Il rejoint `games` une fois ses trois raretés prêtes.
 */
export interface DraftGame {
  name: string;
  steamAppId: string;
  version: number;
  editions: Partial<Record<EditionKind, string>>;
  artwork?: string;
  illustrations?: readonly CatalogueIllustration[];
}

export const CARD_DRAFTS: readonly DraftGame[] = data.drafts as readonly DraftGame[];

/** Le préfixe public des cartes publiées. */
export const CARDS_URL = '/cartes';

/** L'adresse publiée d'une édition, celle que la base enregistre. */
export const publishedCardPath = (game: CatalogueGame, kind: EditionKind) =>
  `${CARDS_URL}/${game.editions[kind]}/${game.version}/`;

/** Les adresses publiées d'un brouillon ou d'une illustration, pour les raretés déjà faites. */
export const draftCardPaths = (
  game: Pick<DraftGame, 'editions' | 'version'>,
): Partial<Record<EditionKind, string>> =>
  Object.fromEntries(
    Object.entries(game.editions).map(([kind, folder]) => [
      kind,
      `${CARDS_URL}/${folder}/${game.version}/`,
    ]),
  );

/** Tous les dossiers d'atelier d'un jeu : ses éditions et celles de ses autres illustrations. */
export const catalogueFolders = (game: CatalogueGame | DraftGame) => [
  ...new Set(
    [game, ...(game.illustrations ?? [])].flatMap((entry) => Object.values(entry.editions)),
  ),
];

/** L'adresse d'atelier d'une édition, servie en développement seulement. */
export const workshopCardPath = (game: CatalogueGame, kind: EditionKind) =>
  `/_proto/${game.editions[kind]}/`;
