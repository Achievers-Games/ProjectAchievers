import type { EditionKind } from '#prisma';
import type { CardFrameTheme } from './card-frame';

/** Chaque catégorie montre ses trois niveaux, un jeu pour chacun. */
export const FRAME_KINDS: EditionKind[] = ['RELIEF', 'VIVANTE', 'MYTHIQUE'];

/** Le nom de chaque catégorie et trois jeux pour la juger, sur la page `/dev/cadres-cartes`. */
export const FRAME_SAMPLES: Record<
  CardFrameTheme,
  { label: string; games: [steamAppId: number, name: string, completion: number][] }
> = {
  underworld: {
    label: 'Enfers',
    games: [
      [601150, 'Devil May Cry 5', 30],
      [379720, 'DOOM', 62],
      [1145360, 'Hades', 100],
    ],
  },
  forest: {
    label: 'Nature',
    games: [
      [1332010, 'Stray', 80],
      [413150, 'Stardew Valley', 55],
      [1057090, 'Ori and the Will of the Wisps', 100],
    ],
  },
  maple: {
    label: 'Orient',
    games: [
      [1687950, 'Persona 5 Royal', 40],
      [2215430, 'Ghost of Tsushima', 64],
      [814380, 'Sekiro: Shadows Die Twice', 100],
    ],
  },
  laboratory: {
    label: 'Laboratoire',
    games: [
      [427520, 'Factorio', 35],
      [1237970, 'Titanfall 2', 70],
      [620, 'Portal 2', 100],
    ],
  },
  neon: {
    label: 'Néon',
    games: [
      [271590, 'Grand Theft Auto V', 45],
      [252950, 'Rocket League', 60],
      [1091500, 'Cyberpunk 2077', 100],
    ],
  },
  kingdom: {
    label: 'Royaume',
    games: [
      [1086940, "Baldur's Gate 3", 38],
      [292030, 'The Witcher 3: Wild Hunt', 72],
      [1245620, 'ELDEN RING', 100],
    ],
  },
  shadow: {
    label: 'Horreur',
    games: [
      [424840, 'Little Nightmares', 50],
      [418370, 'Resident Evil 7', 66],
      [381210, 'Dead by Daylight', 100],
    ],
  },
  tactical: {
    label: 'Guerre',
    games: [
      [553850, 'HELLDIVERS 2', 44],
      [359550, 'Rainbow Six Siege', 58],
      [730, 'Counter-Strike 2', 100],
    ],
  },
  abyss: {
    label: 'Abysses',
    games: [
      [409710, 'BioShock Remastered', 75],
      [1172620, 'Sea of Thieves', 52],
      [264710, 'Subnautica', 100],
    ],
  },
  cosmos: {
    label: 'Cosmos',
    games: [
      [361420, 'ASTRONEER', 67],
      [1085660, 'Destiny 2', 48],
      [275850, "No Man's Sky", 100],
    ],
  },
  arcade: {
    label: 'Arcade',
    games: [
      [268910, 'Cuphead', 33],
      [504230, 'Celeste', 74],
      [391540, 'Undertale', 100],
    ],
  },
  frontier: {
    label: 'Frontière',
    games: [
      [377160, 'Fallout 4', 47],
      [49520, 'Borderlands 2', 61],
      [1174180, 'Red Dead Redemption 2', 100],
    ],
  },
  classic: {
    label: 'Achievers',
    games: [
      [1973530, 'Limbus Company', 29],
      [203160, 'Tomb Raider', 57],
      [4000, "Garry's Mod", 100],
    ],
  },
};
