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
import artData from './game-box-art.json';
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
  /** L'illustration montre tout le bandeau Steam (1920 × 620) ; sinon, l'ancien format (460 × 215). */
  wide?: boolean;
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
  wide?: boolean;
  editions: Partial<Record<EditionKind, string>>;
}

export const CARD_CATALOGUE: readonly CatalogueGame[] = data.games as readonly CatalogueGame[];

/**
 * Un jeu en cours : ses premières raretés sont publiées pour être vérifiées en modération. Il
 * rejoint `games` une fois ses trois raretés prêtes.
 */
export interface DraftGame {
  name: string;
  steamAppId: string;
  /** Ses cartes sont validées : elles sortent des boosters sans attendre les raretés qui manquent. */
  enabled?: boolean;
  version: number;
  editions: Partial<Record<EditionKind, string>>;
  artwork?: string;
  wide?: boolean;
  illustrations?: readonly CatalogueIllustration[];
}

export const CARD_DRAFTS: readonly DraftGame[] = data.drafts as readonly DraftGame[];

/** Les jeux recopiés en base : le catalogue, et les jeux en cours dont les cartes sont validées. */
export const DRAWABLE_GAMES: readonly (CatalogueGame | DraftGame)[] = [
  ...CARD_CATALOGUE,
  ...CARD_DRAFTS.filter((game) => game.enabled),
];

/** Le format d'un bandeau Steam, celui des cartes, et celui des cartes dessinées avant lui. */
export const HERO_RATIO = 1920 / 620;
export const HEADER_RATIO = 460 / 215;
const WIDE = new Set(
  [...CARD_CATALOGUE, ...CARD_DRAFTS]
    .flatMap((game) => [game, ...(game.illustrations ?? [])])
    .filter((entry) => entry.wide)
    .flatMap((entry) => Object.values(entry.editions)),
);
/** Le format de l'illustration d'une carte (`/cartes/<dossier>/…` ou `/_proto/<dossier>/`). */
export const cardRatio = (assetPath: string) =>
  WIDE.has(assetPath.split('/')[2] ?? '') ? HERO_RATIO : HEADER_RATIO;

/** Où regarder dans chaque illustration, en % de sa largeur : par jeu Steam, et par dossier. */
export const ART_FOCUS: Record<string, { focus: number; logo?: string } | undefined> = artData;
/**
 * Le cadrage d'une illustration dans une carte (`object-position` horizontal, en %) : la carte garde
 * toute la hauteur de l'image, et la centre sur son sujet. Un visuel Steam reste centré.
 */
export function cardPosition(path: string | null | undefined) {
  const ratio = cardRatio(path ?? '');
  const room = ratio - HEADER_RATIO;
  const focus = ART_FOCUS[path?.split('/')[2] ?? '']?.focus;
  if (!room || focus === undefined) return 50;
  const start = (focus / 100) * ratio - HEADER_RATIO / 2;
  return Math.round((Math.min(room, Math.max(0, start)) / room) * 1000) / 10;
}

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
