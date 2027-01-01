import { m } from '#lib/paraglide/messages';
import type { CardFrameTheme } from '#lib/card-frame';
import type { CardProgress } from '#lib/collection';
import type { EditionKind, Platform } from '#prisma';

/** Ce que le serveur dit d'une carte tirée, et de quoi deviner une carte rare avant de la voir. */
export interface Clues {
  genres: string[];
  achievements: number;
  medianMinutes: number | null;
}
/** De quoi dessiner la carte dans le cadre de sa catégorie, comme dans la vue en cartes. */
export interface CardFrameInfo {
  theme: CardFrameTheme;
  slug: string;
  platform: Platform;
  console: string | null;
  totalAchievements: number;
  tier: number;
  progress: CardProgress | null;
}
export interface RevealCard {
  editionId?: string;
  bannerCompletion?: number | null;
  kind: EditionKind;
  duplicate: boolean;
  shards: number;
  game: { name: string; headerUrl: string | null } | null;
  assetPath?: string | null;
  /** La mise à jour d'où vient l'illustration, montrée sous le nom du jeu. */
  artwork?: string | null;
  clues?: Clues | null;
  frame?: CardFrameInfo | null;
}

export const RANK: Record<EditionKind, number> = { RELIEF: 0, VIVANTE: 1, MYTHIQUE: 2 };
/** La couleur de chaque rareté, par rang, et la même pour le fond WebGL. */
export const COLORS = ['#60a5fa', '#a78bfa', '#fbbf24'] as const;
export const TINTS: readonly [number, number, number][] = [
  [0.38, 0.65, 0.98],
  [0.65, 0.5, 1],
  [1, 0.72, 0.16],
];

export const editionName: Record<EditionKind, () => string> = {
  RELIEF: () => m.edition_relief(),
  VIVANTE: () => m.edition_vivante(),
  MYTHIQUE: () => m.edition_mythique(),
};

export const backImage = (kind: EditionKind) => `/cards/backs/${kind.toLowerCase()}-portrait.webp`;

/** La meilleure édition du booster : le logo monte jusqu'à son rang, 100, 200 ou 300 %. */
export const bestEdition = (cards: readonly { kind: EditionKind }[]) =>
  cards.reduce<EditionKind>(
    (top, card) => (RANK[card.kind] > RANK[top] ? card.kind : top),
    'RELIEF',
  );

const genreName = (key: string) =>
  (m as unknown as Record<string, (() => string) | undefined>)[`genre_${key}`]?.() ?? key;

/** Les indices d'une Vivante, un par coup : le genre, le nombre de succès, le temps du 100 %. */
export function clueTexts(clues: Clues | null | undefined): string[] {
  if (!clues) return [];
  const items: string[] = [];
  if (clues.genres.length)
    items.push(m.booster_clue_genre({ genre: clues.genres.map(genreName).join(' · ') }));
  if (clues.achievements) items.push(m.booster_clue_achievements({ count: clues.achievements }));
  if (clues.medianMinutes)
    items.push(m.booster_clue_time({ hours: Math.max(1, Math.round(clues.medianMinutes / 60)) }));
  return items;
}

/** Le nom complet d'une carte : le jeu, son illustration quand elle est nommée, et sa rareté. */
export const cardLabel = (card: Pick<RevealCard, 'game' | 'artwork' | 'kind'>) =>
  [card.game?.name ?? '—', card.artwork, editionName[card.kind]()].filter(Boolean).join(' · ');
