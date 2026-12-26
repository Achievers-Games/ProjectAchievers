import { m } from '#lib/paraglide/messages';
import type { Shot } from '#lib/animated-card';
import type { EditionKind } from '#prisma';

/** Ce que le serveur dit d'une carte tirée, et de quoi deviner une Mythique avant de la voir. */
export interface Clues {
  genres: string[];
  achievements: number;
  medianMinutes: number | null;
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
}

export type RevealStage = 'pack' | 'tearing' | 'unpacking' | 'cards' | 'mythique' | 'done';
export type MythiquePhase = 'charge' | 'focus' | 'burst';

export const RANK: Record<EditionKind, number> = { RELIEF: 0, VIVANTE: 1, MYTHIQUE: 2 };

export const editionName: Record<EditionKind, () => string> = {
  RELIEF: () => m.edition_relief(),
  VIVANTE: () => m.edition_vivante(),
  MYTHIQUE: () => m.edition_mythique(),
};

export const TEAR = 750;
/** La Mythique grandit avant le premier indice, entre deux indices, puis après le dernier. */
export const CLUE_START = 700;
export const CLUE_GAP = 1100;
export const CLUE_END = 900;
/** Courte montée lumineuse de la Vivante avant son retournement. */
export const VIVANTE_CHARGE = 340;
export const AUTO_VIVANTE_CHARGE = 170;
export const AUTO_RELIEF_TURN = 280;
export const AUTO_VIVANTE_TURN = 400;
export const AUTO_SHOT_SCALE = 0.68;
/**
 * Le fondu au noir entre deux plans : il commence pendant le travelling et atteint le noir
 * complet au moment où le mouvement s'arrête. Le plan suivant ressort du noir plus vite.
 */
export const FADE_IN = 700;
export const FADE_OUT = 300;
/** Un mouvement de caméra qui démarre et s'arrête en douceur. */
export const EASE = 'cubic-bezier(0.45, 0, 0.55, 1)';
/**
 * Les plans par défaut, sans manifeste : un travelling horizontal sur le bas de la carte, un
 * travelling vertical sur sa droite, puis un dézoom depuis le centre jusqu'à la carte entière.
 * Chaque plan montre plus large que le précédent : plus on en voit, mieux on la reconnaît.
 */
export const DEFAULT_SHOTS: Shot[] = [
  {
    from: { x: 0.02, y: 0.96, zoom: 1.85 },
    to: { x: 0.38, y: 0.96, zoom: 1.85 },
    duration: 1700,
  },
  {
    from: { x: 0.96, y: 0.15, zoom: 1.65 },
    to: { x: 0.96, y: 0.65, zoom: 1.65 },
    duration: 1700,
  },
  { from: { x: 0.5, y: 0.45, zoom: 1.5 }, to: { x: 0.5, y: 0.5, zoom: 1 }, duration: 1900 },
];

/** La meilleure édition du booster : le sachet l'annonce par sa lueur. */
export const bestEdition = (cards: readonly { kind: EditionKind }[]) =>
  cards.reduce<EditionKind>(
    (top, card) => (RANK[card.kind] > RANK[top] ? card.kind : top),
    'RELIEF',
  );

const genreName = (key: string) =>
  (m as unknown as Record<string, (() => string) | undefined>)[`genre_${key}`]?.() ?? key;

/** Les indices d'une Mythique, un par clic : le genre, le nombre de succès, le temps du 100 %. */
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

// Particules fixes : la même gerbe à chaque fois, calculée une seule fois.
const burst = (count: number, reach: number) =>
  Array.from({ length: count }, (_, index) => ({
    angle: (index / count) * 360 + ((index * 37) % 17),
    distance: reach * (0.55 + ((index * 53) % 45) / 100),
    size: 3 + ((index * 29) % 5),
    delay: (index * 11) % 120,
  }));
export const smallBurst = burst(26, 150);
export const bigBurst = burst(72, 420);
export const embers = Array.from({ length: 40 }, (_, index) => ({
  left: (index * 37) % 100,
  delay: (index * 53) % 2600,
  duration: 2600 + ((index * 97) % 2200),
  drift: ((index * 71) % 160) - 80,
}));

/** Le nom complet d'une carte : le jeu, son illustration quand elle est nommée, et sa rareté. */
export const cardLabel = (card: Pick<RevealCard, 'game' | 'artwork' | 'kind'>) =>
  [card.game?.name ?? '—', card.artwork, editionName[card.kind]()].filter(Boolean).join(' · ');
