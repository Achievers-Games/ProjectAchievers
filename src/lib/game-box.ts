import type { Platform } from '#prisma';
import { gameArt } from './art';
import artData from './game-box-art.json';

/** La marque imprimée sur le bandeau de la boîte : sa couleur et son logo viennent d'elle. */
export type BoxBrand =
  'steam' | 'ps5' | 'ps4' | 'ps3' | 'psvita' | 'xbox' | 'x360' | 'blizzard' | 'retro';

export interface BoxGame {
  name: string;
  slug: string;
  platform: Platform;
  console?: string | null;
  headerUrl: string | null;
  heroUrl?: string | null;
}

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
const ART: Record<string, BoxArt | undefined> = artData;

const STEAM_APP = /\/apps\/(\d+)\//;

/** Les images d'une boîte : la grande pour la face, et l'en-tête, léger, pour la tranche. */
export function boxArt(game: BoxGame) {
  const id = STEAM_APP.exec(game.heroUrl ?? '')?.[1] ?? STEAM_APP.exec(game.headerUrl ?? '')?.[1];
  const known = id ? ART[id] : undefined;
  const classic = game.headerUrl ? gameArt(game.headerUrl) : [];
  return {
    hero: game.heroUrl ?? (classic.length > 1 ? classic[0] : null) ?? null,
    header: game.headerUrl,
    focus: known?.focus ?? 50,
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
export const HERO_RATIO = 1920 / 620;
export const HEADER_RATIO = 460 / 215;

/**
 * Le cadrage d'une image (`object-position`, en %) pour que la face montre `focus` au centre et que
 * la tranche montre ce qui la borde à gauche : fermée, la boîte porte une seule illustration.
 */
export function boxPosition(side: 'cover' | 'spine', focus: number, ratio: number) {
  const width = ART_HEIGHT * ratio;
  const coverStart = Math.min(
    width - COVER_WIDTH,
    Math.max(SPINE_WIDTH, (focus / 100) * width - COVER_WIDTH / 2),
  );
  const start = side === 'cover' ? coverStart : coverStart - SPINE_WIDTH;
  const size = side === 'cover' ? COVER_WIDTH : SPINE_WIDTH;
  return Math.round((start / (width - size)) * 1000) / 10;
}
