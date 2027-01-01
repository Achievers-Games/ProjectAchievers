import type { EditionKind, Platform } from '#prisma';
import { editionStill, editionThumb } from './animated-card';
import { gameArt } from './art';
import { cardRatio, HEADER_RATIO, HERO_RATIO } from './card-catalogue';
import artData from './game-box-art.json';

/** La marque imprimée sur le bandeau de la boîte : sa couleur et son logo viennent d'elle. */
export type BoxBrand =
  'steam' | 'ps5' | 'ps4' | 'ps3' | 'psvita' | 'xbox' | 'x360' | 'blizzard' | 'retro';

/** Une image sortie d'un booster, montrée à la place du visuel Steam. */
export interface EditionCover {
  editionId: string;
  kind: EditionKind;
  assetPath: string;
  /** La mise à jour du jeu d'où vient l'illustration, si connue. */
  artwork: string | null;
}

export interface BoxGame {
  name: string;
  slug: string;
  platform: Platform;
  console?: string | null;
  headerUrl: string | null;
  heroUrl?: string | null;
  cover?: EditionCover | null;
  totalAchievements?: number;
  progress?: { completion: number } | null;
}

/**
 * La part de l'image en couleur, en % depuis le bas : l'avancement du joueur. Sans joueur ou sans
 * succès à débloquer, rien à mesurer : l'image garde toutes ses couleurs.
 */
export const colorShare = ({ progress, totalAchievements }: BoxGame) =>
  progress && totalAchievements ? progress.completion : null;

/** Une liste PSN ou Xbox peut valoir pour deux consoles (« PS4/PS5 ») : la plus récente l'emporte. */
export function boxBrand({ platform, console }: Pick<BoxGame, 'platform' | 'console'>): BoxBrand {
  const on = (name: string) => Boolean(console?.includes(name));
  if (platform === 'PSN') {
    if (on('PS5')) return 'ps5';
    if (on('PS4')) return 'ps4';
    if (on('PS3')) return 'ps3';
    return on('Vita') ? 'psvita' : 'ps4';
  }
  if (platform === 'XBOX') return on('360') && !on('One') && !on('Series') ? 'x360' : 'xbox';
  return platform === 'BLIZZARD' ? 'blizzard' : platform === 'RETRO' ? 'retro' : 'steam';
}

/** Les logos de `static/brand/platforms.svg` : le sigle de la tranche, puis ceux de la face. */
export const BRAND_LOGOS: Record<BoxBrand, { mark: string; cover: string[] }> = {
  steam: { mark: 'steam-mark', cover: ['steam'] },
  ps5: { mark: 'playstation-mark', cover: ['playstation-mark', 'ps5'] },
  ps4: { mark: 'playstation-mark', cover: ['playstation-mark', 'ps4'] },
  ps3: { mark: 'playstation-mark', cover: ['playstation-mark', 'ps3'] },
  psvita: { mark: 'playstation-mark', cover: ['playstation-mark', 'psvita'] },
  xbox: { mark: 'xbox-mark', cover: ['xbox-mark', 'xbox'] },
  x360: { mark: 'xbox-mark', cover: ['xbox-mark', 'xbox'] },
  blizzard: { mark: 'blizzard-mark', cover: ['blizzard'] },
  retro: { mark: 'retro-mark', cover: ['retro-mark'] },
};

/** La partie dessinée de chaque logo : un `<use>` garde sa place, pas sa taille. */
export const LOGO_SIZES: Record<string, [width: number, height: number]> = {
  steam: [281, 89.4],
  xbox: [713.6, 202],
  blizzard: [1000, 520.7],
  ps3: [24, 5.6],
  ps4: [24, 5.6],
  ps5: [24, 5.6],
  psvita: [24, 4.4],
};

interface BoxArt {
  /** Où regarder dans la grande image, en % de sa largeur. */
  focus: number;
  /** `blanc` : un logo sombre, illisible sur l'illustration ; `texte` : pas de logo utilisable. */
  logo?: string;
}
/** Par jeu Steam, et par dossier pour les images des boosters. */
const ART: Record<string, BoxArt | undefined> = artData;

const STEAM_APP = /\/apps\/(\d+)\//;

/** Les images d'une boîte : la grande pour la face, et l'en-tête, léger, pour la tranche. */
export function boxArt(game: BoxGame) {
  const { cover } = game;
  const id = STEAM_APP.exec(game.heroUrl ?? '')?.[1] ?? STEAM_APP.exec(game.headerUrl ?? '')?.[1];
  const known = id ? ART[id] : undefined;
  const classic = game.headerUrl ? gameArt(game.headerUrl) : [];
  // `/cartes/<dossier>/<version>/` : le dossier dit quelle illustration regarder.
  const folder = cover?.assetPath.split('/')[2] ?? '';
  return {
    hero: cover
      ? editionStill(cover.assetPath, null)
      : (game.heroUrl ?? (classic.length > 1 ? classic[0] : null) ?? null),
    header: cover ? editionThumb(cover.assetPath, game.headerUrl) : game.headerUrl,
    heroRatio: cover ? cardRatio(cover.assetPath) : HERO_RATIO,
    focus: (cover ? ART[folder] : known)?.focus ?? 50,
    logo:
      id && known?.logo !== 'texte'
        ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/logo.png`
        : null,
    whiteLogo: known?.logo === 'blanc',
  };
}

// La jaquette d'une boîte, en millimètres : la face, la tranche, et la hauteur de l'illustration.
export const COVER_WIDTH = 130;
export const SPINE_WIDTH = 14;
export const ART_HEIGHT = 143;
/** La jaquette dépliée : dos, tranche et face. */
export const JACKET_WIDTH = 261;

export { HEADER_RATIO, HERO_RATIO };

/**
 * Le cadrage d'une image (`object-position`, en %) pour que la face montre `focus` au centre et que
 * la tranche montre ce qui la borde à gauche : fermée, la boîte porte une seule illustration.
 */
export function boxPosition(side: 'cover' | 'spine' | 'jacket', focus: number, ratio: number) {
  const width = ART_HEIGHT * ratio;
  if (side === 'jacket') {
    const start = (focus / 100) * width - JACKET_WIDTH / 2;
    const room = width - JACKET_WIDTH;
    return Math.round((Math.min(room, Math.max(0, start)) / room) * 1000) / 10;
  }
  const coverStart = Math.min(
    width - COVER_WIDTH,
    Math.max(SPINE_WIDTH, (focus / 100) * width - COVER_WIDTH / 2),
  );
  const start = side === 'cover' ? coverStart : coverStart - SPINE_WIDTH;
  const size = side === 'cover' ? COVER_WIDTH : SPINE_WIDTH;
  return Math.round((start / (width - size)) * 1000) / 10;
}
