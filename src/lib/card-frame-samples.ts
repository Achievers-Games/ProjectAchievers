import type { CardFrameTheme } from './card-frame';

/** Le nom de chaque catégorie et trois jeux pour la juger, sur la page `/dev/cadres-cartes`. */
export const FRAME_SAMPLES: Record<
  CardFrameTheme,
  { label: string; games: [steamAppId: number, name: string, completion: number][] }
> = {
  underworld: {
    label: 'Enfers',
    games: [
      [1145360, 'Hades', 100],
      [379720, 'DOOM', 62],
      [601150, 'Devil May Cry 5', 30],
    ],
  },
  forest: {
    label: 'Nature',
    games: [
      [1057090, 'Ori and the Will of the Wisps', 100],
      [413150, 'Stardew Valley', 55],
      [1332010, 'Stray', 80],
    ],
  },
  maple: {
    label: 'Orient',
    games: [
      [814380, 'Sekiro: Shadows Die Twice', 100],
      [2215430, 'Ghost of Tsushima', 64],
      [1687950, 'Persona 5 Royal', 40],
    ],
  },
  laboratory: {
    label: 'Laboratoire',
    games: [
      [620, 'Portal 2', 100],
      [1237970, 'Titanfall 2', 70],
      [427520, 'Factorio', 35],
    ],
  },
  neon: {
    label: 'Néon',
    games: [
      [1091500, 'Cyberpunk 2077', 100],
      [252950, 'Rocket League', 60],
      [271590, 'Grand Theft Auto V', 45],
    ],
  },
  kingdom: {
    label: 'Royaume',
    games: [
      [1245620, 'ELDEN RING', 100],
      [292030, 'The Witcher 3: Wild Hunt', 72],
      [1086940, "Baldur's Gate 3", 38],
    ],
  },
  shadow: {
    label: 'Horreur',
    games: [
      [381210, 'Dead by Daylight', 100],
      [418370, 'Resident Evil 7', 66],
      [424840, 'Little Nightmares', 50],
    ],
  },
  tactical: {
    label: 'Guerre',
    games: [
      [730, 'Counter-Strike 2', 100],
      [359550, 'Rainbow Six Siege', 58],
      [553850, 'HELLDIVERS 2', 44],
    ],
  },
  abyss: {
    label: 'Abysses',
    games: [
      [264710, 'Subnautica', 100],
      [1172620, 'Sea of Thieves', 52],
      [409710, 'BioShock Remastered', 75],
    ],
  },
  cosmos: {
    label: 'Cosmos',
    games: [
      [275850, "No Man's Sky", 100],
      [1085660, 'Destiny 2', 48],
      [361420, 'ASTRONEER', 67],
    ],
  },
  arcade: {
    label: 'Arcade',
    games: [
      [391540, 'Undertale', 100],
      [504230, 'Celeste', 74],
      [268910, 'Cuphead', 33],
    ],
  },
  frontier: {
    label: 'Frontière',
    games: [
      [1174180, 'Red Dead Redemption 2', 100],
      [49520, 'Borderlands 2', 61],
      [377160, 'Fallout 4', 47],
    ],
  },
  classic: {
    label: 'Achievers',
    games: [
      [4000, "Garry's Mod", 100],
      [203160, 'Tomb Raider', 57],
      [1973530, 'Limbus Company', 29],
    ],
  },
};
