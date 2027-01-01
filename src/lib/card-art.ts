import { CARD_CATALOGUE, CARD_DRAFTS } from './card-catalogue';
import artData from './game-box-art.json';

/**
 * La zone d'une illustration que le site montre : la même, depuis la même image, sur une carte et
 * sur la jaquette dépliée d'une boîte. Fermée, la boîte en montre la tranche et la face.
 */

// La jaquette d'une boîte, en millimètres : la face, la tranche, et la hauteur de l'illustration.
export const COVER_WIDTH = 130;
export const SPINE_WIDTH = 14;
export const ART_HEIGHT = 143;
/** La jaquette dépliée : le dos, de la largeur de la face, la tranche au milieu, puis la face. */
export const JACKET_WIDTH = 2 * COVER_WIDTH + SPINE_WIDTH;

/** Le format de la zone : 1188 × 620 dans une library hero de 1920 × 620. */
export const ART_RATIO = JACKET_WIDTH / ART_HEIGHT;
export const HERO_RATIO = 1920 / 620;
export const HEADER_RATIO = 460 / 215;

const FITTED = new Set(
  [...CARD_CATALOGUE, ...CARD_DRAFTS]
    .flatMap((game) => [game, ...(game.illustrations ?? [])])
    .filter((entry) => entry.fitted)
    .flatMap((entry) => Object.values(entry.editions)),
);

// `/cartes/<dossier>/<version>/…` ou `/_proto/<dossier>/…`
const folderOf = (path: string) => path.split('/')[2] ?? '';

/** Le format de l'image d'une carte : celui de la zone, ou celui des cartes dessinées avant elle. */
export const cardRatio = (path: string) => (FITTED.has(folderOf(path)) ? ART_RATIO : HEADER_RATIO);

interface ArtSettings {
  /** Le sujet, à mettre au centre de la face, en % de la largeur de l'image. */
  focus: number;
  /** `blanc` : un logo sombre, illisible sur l'illustration ; `texte` : pas de logo utilisable. */
  logo?: string;
}
/** Par jeu Steam pour sa library hero, et par dossier pour les cartes dessinées avant la zone. */
export const ART: Record<string, ArtSettings | undefined> = artData;

/** Le centre de la face, dans la zone. */
const FACE_CENTRE = ((JACKET_WIDTH - COVER_WIDTH / 2) / JACKET_WIDTH) * 100;
/** Le sujet d'une carte, en % de la largeur de son image. */
export const cardFocus = (path: string) =>
  FITTED.has(folderOf(path)) ? FACE_CENTRE : (ART[folderOf(path)]?.focus ?? 50);

/**
 * Le cadrage d'une image (`object-position`, en %) : `focus` au centre de la face, autant que la
 * jaquette entière tient dans l'image. Fermée, la boîte montre donc ce qu'elle montre dépliée.
 */
export function boxPosition(side: 'cover' | 'spine' | 'jacket', focus: number, ratio: number) {
  const width = ART_HEIGHT * ratio;
  const jacket = Math.min(
    width - JACKET_WIDTH,
    Math.max(0, (focus / 100) * width - JACKET_WIDTH + COVER_WIDTH / 2),
  );
  const [offset, size] = {
    jacket: [0, JACKET_WIDTH],
    spine: [COVER_WIDTH, SPINE_WIDTH],
    cover: [COVER_WIDTH + SPINE_WIDTH, COVER_WIDTH],
  }[side] as [number, number];
  const room = width - size;
  // Une image au format de la zone remplit la jaquette : rien à décaler.
  return room < 0.01 ? 50 : Math.round(((jacket + offset) / room) * 10000) / 100;
}

/** Le cadrage d'une image dans une carte : la zone de la jaquette. Un visuel Steam reste centré. */
export function cardPosition(path: string | null | undefined) {
  const folder = folderOf(path ?? '');
  return ART[folder] ? boxPosition('jacket', cardFocus(path ?? ''), cardRatio(path ?? '')) : 50;
}
