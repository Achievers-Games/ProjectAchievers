import type { CardFrameTheme } from './card-frame';

/**
 * Les dessins des cadres par catégorie, dans le repère de la carte (920 × 583). Un coin se dessine en
 * haut à gauche et se répète en miroir ; un côté se dessine à gauche ; la crête est centrée en haut et
 * le pendentif en bas, chacun autour de son point d'ancrage.
 */
type Paint = 'metal' | 'base' | 'accent' | 'light' | 'none';
export interface Shape {
  d: string;
  fill?: Paint;
  stroke?: Paint;
  width?: number;
  at?: string;
  /** `glow` : s'embrase au survol. `turn` : tourne sur lui-même. */
  motion?: 'glow' | 'turn';
}
export interface FrameDesign {
  /** Métal (clair, moyen, sombre), matière (claire, sombre) et lumière (claire, vive, profonde). */
  metal: [string, string, string];
  base: [string, string];
  accent: [string, string, string];
  /** Le fond de la carte derrière le titre. */
  body: [string, string];
  /** Le contour de la carte : arrondi, à pans coupés, droit, ou en marches de pixels. */
  outline: 'round' | 'cut' | 'square' | 'pixel';
  corner: Shape[];
  side: Shape[];
  crest: Shape[];
  pendant: Shape[];
}
const disc = (r: number, x = 0, y = 0) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}Z`;
const star = (points: number, outer: number, inner: number) =>
  `M${Array.from({ length: points * 2 }, (_, i) => {
    const angle = (Math.PI * i) / points - Math.PI / 2;
    const r = i % 2 ? inner : outer;
    return `${(Math.cos(angle) * r).toFixed(1)} ${(Math.sin(angle) * r).toFixed(1)}`;
  }).join('L')}Z`;
const MAPLE =
  'M0 24L-2 9L-15 14L-12 6L-25 1L-18-4L-22-14L-11-11L-7-16L0-28L7-16L11-11L22-14L18-4L25 1L12 6L15 14L2 9Z';
const LEAF = 'M0 0Q7-14 34-5Q24 12 0 0ZM1 0Q14 1 28-4';
const BLADE = 'M0-62L6-50V18H-6V-50Z';

export const FRAME_DESIGNS: Record<CardFrameTheme, FrameDesign> = {
  underworld: {
    metal: ['#ffce90', '#9a5535', '#391c1b'],
    base: ['#4d2428', '#0b0a0f'],
    accent: ['#ffe1a1', '#f9743e', '#911e29'],
    body: ['#43202a', '#120a10'],
    outline: 'cut',
    corner: [
      {
        d: 'M-16 64L-16 19L19-16L85-16L62 5L36 11L11 36L5 62Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.6,
      },
      { d: 'M-8 46V21L21-8H60L43 1H25L1 25V43Z', stroke: 'metal', width: 1.7 },
      {
        d: 'M-12 50L4 32L-1 23L26 8L22 0L54-10M26 8L41 9L52 1',
        stroke: 'accent',
        width: 2.8,
        motion: 'glow',
      },
      { d: 'M6 21L21 6L34 8L28 21L16 28Z', fill: 'accent', stroke: 'metal', width: 1.2 },
    ],
    side: [
      {
        d: 'M0-55L14-29L25 0L14 29L0 55L-14 29L-25 0L-14-29Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.4,
      },
      { d: 'M0-38L8-17L-5-3L8 11L0 37', stroke: 'accent', width: 3, motion: 'glow' },
    ],
    crest: [
      {
        d: 'M-141-2L-105-29L-55-29L-29-48L-13-43L0-67L13-43L29-48L55-29L105-29L141-2L87-4L56 6L29 3L0 34L-29 3L-56 6L-87-4Z',
        fill: 'base',
        stroke: 'metal',
        width: 3.1,
      },
      {
        d: 'M-119-9h20v-9h20v9h-9v-4h-6v9h31L-30-26M119-9H99v-9H79v9h9v-4h6v9H63L30-26',
        stroke: 'metal',
        width: 1.9,
      },
      {
        d: 'M0-49L17-26L15-5L0 12L-15-5L-17-26Z',
        fill: 'accent',
        stroke: 'light',
        width: 1.6,
        motion: 'glow',
      },
      { d: 'M0-44V7M-14-25L0-17L14-25', stroke: 'light', width: 1 },
    ],
    pendant: [
      {
        d: 'M-96-6L-54-8L-30 2L0-4L30 2L54-8L96-6L58 8L26 12L0 44L-26 12L-58 8Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.4,
      },
      {
        d: 'M0 2L9 14L0 32L-9 14Z',
        fill: 'accent',
        stroke: 'light',
        width: 1.3,
        motion: 'glow',
      },
    ],
  },
  forest: {
    metal: ['#ffe9bd', '#b98246', '#5f4526'],
    base: ['#33696a', '#0e262e'],
    accent: ['#ecffdf', '#85dace', '#326b67'],
    body: ['#25434a', '#0b181e'],
    outline: 'round',
    corner: [
      {
        d: 'M-10 56V9Q-10-10 9-10H62L39-2Q12 4 5 32Z',
        fill: 'base',
        stroke: 'metal',
        width: 2,
      },
      {
        d: 'M-16 40Q-11 3 34-16Q32 3 14 13Q4 30-16 40Z',
        fill: 'accent',
        stroke: 'metal',
        width: 1.5,
        motion: 'glow',
      },
      { d: 'M-11 34Q4 8 28-10M2 15L0 4M12 7L22 6', stroke: 'light', width: 1 },
      { d: LEAF, fill: 'base', stroke: 'metal', width: 1.3, at: 'translate(44-6) rotate(14)' },
      {
        d: LEAF,
        fill: 'base',
        stroke: 'metal',
        width: 1.3,
        at: 'translate(-6 44) rotate(76) scale(1-1)',
      },
    ],
    side: [
      {
        d: 'M0-35L9-11L20 0L9 11L0 35L-9 11L-20 0L-9-11Z',
        fill: 'base',
        stroke: 'metal',
        width: 1.9,
      },
      { d: LEAF, fill: 'base', stroke: 'metal', width: 1.3, at: 'translate(0-30) rotate(-90)' },
      { d: LEAF, fill: 'base', stroke: 'metal', width: 1.3, at: 'translate(0 30) rotate(90)' },
      {
        d: 'M0-14L9 0L0 14L-9 0Z',
        fill: 'accent',
        stroke: 'light',
        width: 1.1,
        motion: 'glow',
      },
    ],
    crest: [
      {
        d: 'M11-4C44-5 73-25 101-35S143-44 164-56M-11-4C-44-5-73-25-101-35S-143-44-164-56',
        stroke: 'metal',
        width: 2.8,
      },
      ...(
        [
          [19, -6, -76, 0.84],
          [30, -8, 22, 0.7],
          [48, -16, -64, 1.1],
          [66, -19, 20, 0.82],
          [85, -27, -48, 0.93],
          [107, -32, 5, 0.77],
          [125, -37, -27, 0.96],
        ] as const
      ).flatMap(([x, y, angle, scale]) =>
        [1, -1].map((side): Shape => ({
          d: LEAF,
          fill: 'base',
          stroke: 'metal',
          width: 1.3,
          at: `translate(${side * (9 + x)} ${y - 6}) scale(${side * scale} ${scale}) rotate(${angle})`,
        })),
      ),
      {
        d: 'M0-40L20-18L19 3L0 27L-19 3L-20-18Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.6,
      },
      {
        d: 'M0-32L13-14L12 1L0 17L-12 1L-13-14Z',
        fill: 'accent',
        stroke: 'light',
        width: 1.2,
        motion: 'glow',
      },
    ],
    pendant: [
      {
        d: 'M-80 0Q-29-2-17 11L0 32L17 11Q29-2 80 0L41-8H-41Z',
        fill: 'base',
        stroke: 'metal',
        width: 2,
      },
      {
        d: 'M0-5L10 9L0 22L-10 9Z',
        fill: 'accent',
        stroke: 'light',
        width: 1.2,
        motion: 'glow',
      },
    ],
  },
  maple: {
    metal: ['#ffe0a6', '#b9743c', '#5a2a1c'],
    base: ['#8d1f2b', '#2c0d14'],
    accent: ['#ffd9b0', '#ff5a4a', '#a31532'],
    body: ['#3a1119', '#150a10'],
    outline: 'square',
    corner: [
      { d: 'M-16 92V-16H118L104-3H3V80Z', fill: 'base', stroke: 'metal', width: 2.6 },
      { d: 'M-7 78V-8H92', stroke: 'metal', width: 1.4 },
      { d: 'M14 62V14H66M24 46V24H48', stroke: 'metal', width: 2 },
      {
        d: MAPLE,
        fill: 'accent',
        stroke: 'light',
        width: 1.4,
        at: 'translate(7 7) rotate(-42) scale(1.02)',
        motion: 'glow',
      },
      {
        d: 'M0 22V-20M0 2L-16-8M0 2L16-8',
        stroke: 'light',
        width: 1,
        at: 'translate(7 7) rotate(-42)',
      },
    ],
    side: [
      { d: rect(-9, -66, 18, 132), fill: 'base', stroke: 'metal', width: 2 },
      {
        d: 'M-9-48L9-34L-9-20L9-6L-9 8L9 22L-9 36L9 50M9-48L-9-34L9-20L-9-6L9 8L-9 22L9 36L-9 50',
        stroke: 'metal',
        width: 1.5,
      },
      { d: 'M0-14L12 0L0 14L-12 0Z', fill: 'accent', stroke: 'light', width: 1.3, motion: 'glow' },
    ],
    crest: [
      { d: disc(37, 0, -20), fill: 'accent', stroke: 'light', width: 1.5, motion: 'glow' },
      {
        d: 'M-152-34Q-92-16 0-16T152-34L143-8Q84 3 0 3T-143-8Z',
        fill: 'base',
        stroke: 'metal',
        width: 3,
      },
      { d: 'M-136-20Q-80-8 0-8T136-20', stroke: 'metal', width: 1.4 },
      { d: 'M-88-2L-94 22H-76L-74 0M88-2L94 22H76L74 0', fill: 'base', stroke: 'metal', width: 2 },
      { d: rect(-13, -6, 26, 26), fill: 'base', stroke: 'metal', width: 2 },
      { d: 'M0-1V15M-7 4H7M-5 11H5', stroke: 'light', width: 1.8 },
    ],
    pendant: [
      { d: 'M-70-6H70L58 6H-58Z', fill: 'base', stroke: 'metal', width: 2 },
      { d: 'M0 2L11 13L0 24L-11 13Z', fill: 'accent', stroke: 'light', width: 1.3, motion: 'glow' },
      { d: 'M-5 24L-8 50M0 24V54M5 24L8 50', stroke: 'accent', width: 2.6 },
    ],
  },
  laboratory: {
    metal: ['#f6fbff', '#8ea4b2', '#3a4b58'],
    base: ['#e3ebf0', '#8296a3'],
    accent: ['#eaffff', '#42d4ff', '#1260b8'],
    body: ['#22313c', '#0b1218'],
    outline: 'cut',
    corner: [
      { d: 'M-16 96V2L2-16H122L106 2H30L2 30V80Z', fill: 'base', stroke: 'metal', width: 2 },
      { d: 'M-8 70V6L6-8H86', stroke: 'metal', width: 1.3 },
      { d: 'M-4 62V9L9-4H78', stroke: 'accent', width: 4, motion: 'glow' },
      { d: disc(4, 98, -7) + disc(4, -7, 82), fill: 'metal' },
      { d: 'M30 8L8 30V16L16 8Z', fill: 'accent', motion: 'glow' },
    ],
    side: [
      { d: 'M-12-58L8-70V70L-12 58Z', fill: 'base', stroke: 'metal', width: 2 },
      { d: 'M-4-44V44', stroke: 'accent', width: 5, motion: 'glow' },
      { d: 'M4-52H14M4-30H10M4-8H14M4 14H10M4 36H14', stroke: 'metal', width: 2 },
    ],
    crest: [
      {
        d: 'M-132-8L-114-24H-44L-30-40H30L44-24H114L132-8L112 6H-112Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.4,
      },
      { d: 'M-108-9H-52M52-9H108', stroke: 'accent', width: 4, motion: 'glow' },
      { d: disc(31, 0, -16), fill: 'metal', stroke: 'metal', width: 2 },
      {
        d: 'M0-26L22-14L8-7ZM23-12L21 14L8 2ZM19 17L-4 27L1 9ZM-7 26L-24 9L-7 6ZM-25 5L-19-18L-7-4ZM-16-20L-3-26L-1-9Z',
        fill: 'base',
        at: 'translate(0 -16)',
        motion: 'turn',
      },
      { d: disc(7, 0, -16), fill: 'accent', stroke: 'light', width: 1.2, motion: 'glow' },
    ],
    pendant: [
      { d: 'M-84-6H84L66 11H24L14 20H-14L-24 11H-66Z', fill: 'base', stroke: 'metal', width: 2 },
      { d: 'M-54 2H-22M22 2H54M-8 10H8', stroke: 'accent', width: 3.4, motion: 'glow' },
    ],
  },
  neon: {
    metal: ['#ff8df0', '#a33cff', '#1ad5ff'],
    base: ['#2b1250', '#0a0618'],
    accent: ['#eaffff', '#19f0ff', '#0a6cff'],
    body: ['#1d0f3a', '#07050f'],
    outline: 'cut',
    corner: [
      { d: 'M-18 118V6L6-18H142L126-4H12L-4 12V104Z', fill: 'base', stroke: 'metal', width: 3 },
      { d: 'M-10 88V9L9-10H104', stroke: 'accent', width: 3, motion: 'glow' },
      { d: 'M14 58V30L30 14H74M25 46V36L36 25H56', stroke: 'metal', width: 3, motion: 'glow' },
      { d: 'M112-12h8l-7 7h-8ZM126-12h8l-7 7h-8Z', fill: 'light' },
    ],
    side: [
      { d: 'M-14-74L6-54V54L-14 74Z', fill: 'base', stroke: 'metal', width: 2.4 },
      {
        d: 'M-8-36L4-24M-8-18L4-6M-8 0L4 12M-8 18L4 30',
        stroke: 'accent',
        width: 4,
        motion: 'glow',
      },
    ],
    crest: [
      {
        d: 'M-168-6L-146-28H-62L-42-48H42L62-28H146L168-6H66L54 8H-54L-66-6Z',
        fill: 'base',
        stroke: 'metal',
        width: 3,
      },
      { d: 'M-136-17H-70M136-17H70', stroke: 'accent', width: 4, motion: 'glow' },
      {
        d: 'M8-44L-20-16H-3L-12 6L20-22H3Z',
        fill: 'accent',
        stroke: 'light',
        width: 1.6,
        motion: 'glow',
      },
      {
        d: 'M-52-20V-8M-46-20V-8M-36-20V-8M-32-20V-8M52-20V-8M46-20V-8M36-20V-8M32-20V-8',
        stroke: 'metal',
        width: 2.4,
      },
    ],
    pendant: [
      {
        d: 'M-112-4H112L90 16H30L20 26H-20L-30 16H-90Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.6,
      },
      { d: 'M-80 6H-38M80 6H38M-10 16H10', stroke: 'accent', width: 3.4, motion: 'glow' },
    ],
  },
  kingdom: {
    metal: ['#fff0c0', '#c39040', '#5b3a16'],
    base: ['#3a4560', '#10131f'],
    accent: ['#f4fbff', '#6fb4ff', '#234a9c'],
    body: ['#252b40', '#0c0e18'],
    outline: 'square',
    corner: [
      {
        d: 'M-18 104L-18-18H122L96-6Q70 2 46 2Q48 20 30 30Q20 48 2 46Q2 70-6 90Z',
        fill: 'base',
        stroke: 'metal',
        width: 3,
      },
      { d: 'M-10 84V-10H100', stroke: 'metal', width: 1.5 },
      {
        d: 'M-4 40Q-2 14 14 14Q14-2 40-4M12 12L46 46M46 46Q32 48 26 38M46 46Q48 32 38 26',
        stroke: 'metal',
        width: 3,
      },
      {
        d: 'M0-15L10 0L0 15L-10 0Z',
        fill: 'accent',
        stroke: 'light',
        width: 1.4,
        at: 'translate(4 4) rotate(-45)',
        motion: 'glow',
      },
      { d: disc(3.5, 72, -8) + disc(3.5, -8, 72), fill: 'metal' },
    ],
    side: [
      {
        d: 'M0-78L9-52L16-24L9 0L16 24L9 52L0 78L-9 52L-16 24L-9 0L-16-24L-9-52Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.4,
      },
      { d: 'M0-60V-22M0 60V22', stroke: 'metal', width: 2 },
      { d: 'M0-18L10 0L0 18L-10 0Z', fill: 'accent', stroke: 'light', width: 1.4, motion: 'glow' },
    ],
    crest: [
      { d: BLADE, fill: 'metal', stroke: 'metal', width: 1, at: 'translate(-34 -22) rotate(-64)' },
      { d: BLADE, fill: 'metal', stroke: 'metal', width: 1, at: 'translate(34 -22) rotate(64)' },
      {
        d: 'M-132-2Q-92-22-50-12L-34 4H34L50-12Q92-22 132-2Q90 2 62 12H-62Q-90 2-132-2Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.6,
      },
      {
        d: 'M0-56Q16-46 34-48V-20Q32 8 0 24Q-32 8-34-20V-48Q-16-46 0-56Z',
        fill: 'base',
        stroke: 'metal',
        width: 3.4,
      },
      {
        d: 'M0-46Q13-38 26-39V-19Q24 2 0 15Q-24 2-26-19V-39Q-13-38 0-46Z',
        stroke: 'metal',
        width: 1.3,
      },
      { d: 'M0-34L13-16L0 4L-13-16Z', fill: 'accent', stroke: 'light', width: 1.6, motion: 'glow' },
    ],
    pendant: [
      {
        d: 'M-104-6Q-60-8-34 2L0 30L34 2Q60-8 104-6Q62 8 40 12L0 42L-40 12Q-62 8-104-6Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.4,
      },
      { d: 'M0 2L9 13L0 25L-9 13Z', fill: 'accent', stroke: 'light', width: 1.3, motion: 'glow' },
    ],
  },
  shadow: {
    metal: ['#d6cdc6', '#77686b', '#2a2025'],
    base: ['#3a2c35', '#0b070b'],
    accent: ['#ffd7c8', '#ee2440', '#6b0018'],
    body: ['#23161d', '#080508'],
    outline: 'round',
    corner: [
      {
        d: 'M-10 128Q-20 70-14 34Q-34 30-44 6Q-22 14-10 8Q-16-8-12-26Q-2-10 8-10Q14-22 6-44Q30-34 34-14Q70-20 128-10Q84-4 58 2Q78 8 84 24Q58 14 38 14Q46 28 42 46Q32 26 18 20Q18 36 14 58Q10 42 6 40Q2 84-10 128Z',
        fill: 'base',
        stroke: 'metal',
        width: 2,
      },
      { d: 'M-8 96Q-12 40 4 22Q22-2 96-7', stroke: 'metal', width: 1.3 },
      { d: 'M2 30Q8 8 30 2Q20 14 18 18Q10 22 2 30Z', fill: 'accent', motion: 'glow' },
    ],
    side: [
      {
        d: 'M4-92Q-6-50 2-28Q-20-26-34-38Q-22-12 0-8Q-14 2-36 0Q-20 14 0 12Q-16 24-30 40Q-8 32 2 28Q-6 54 4 92Q14 40 10 0Q14-46 4-92Z',
        fill: 'base',
        stroke: 'metal',
        width: 1.8,
      },
      { d: 'M5-44Q0 0 5 44', stroke: 'accent', width: 2.6, motion: 'glow' },
    ],
    crest: [
      {
        d: 'M-176 2Q-120-18-84-14Q-96-28-92-46Q-76-26-56-24Q-62-42-50-62Q-42-40-24-36Q-14-50 0-78Q14-50 24-36Q42-40 50-62Q62-42 56-24Q76-26 92-46Q96-28 84-14Q120-18 176 2Q110-2 64 10Q36 26 0 28Q-36 26-64 10Q-110-2-176 2Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.4,
      },
      {
        d: 'M-46-8Q0-44 46-8Q0 24-46-8Z',
        fill: 'accent',
        stroke: 'light',
        width: 1.6,
        motion: 'glow',
      },
      { d: 'M0-25Q9-8 0 8Q-9-8 0-25Z', fill: 'base' },
      { d: 'M-60-10Q-52-20-40-26M60-10Q52-20 40-26M-30 14Q0 26 30 14', stroke: 'metal', width: 2 },
    ],
    pendant: [
      {
        d: 'M-120-4Q-60-10-40 2Q-42 18-34 34Q-24 14-14 10Q-10 34 0 56Q10 34 14 10Q24 14 34 34Q42 18 40 2Q60-10 120-4Q60-16 0-12Q-60-16-120-4Z',
        fill: 'base',
        stroke: 'metal',
        width: 2,
      },
      { d: 'M0-6Q5 10 0 34Q-5 10 0-6Z', fill: 'accent', motion: 'glow' },
    ],
  },
  tactical: {
    metal: ['#dfe3d2', '#7d8568', '#31362a'],
    base: ['#4b523e', '#1a1d16'],
    accent: ['#fff3c9', '#ffb22e', '#a85400'],
    body: ['#2b3025', '#0e100c'],
    outline: 'cut',
    corner: [
      {
        d: 'M-18 112V-18H132L116 0H40L24 16H16V24L0 40V96Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.6,
      },
      {
        d: 'M54-14h12l-10 10h-12ZM76-14h12l-10 10h-12ZM98-14h12l-10 10h-12Z',
        fill: 'accent',
        motion: 'glow',
      },
      { d: 'M-14 54V66L-4 56V44ZM-14 76V88L-4 78V66Z', fill: 'accent', motion: 'glow' },
      { d: disc(6, -3, -3), fill: 'metal' },
      { d: 'M-7-3H1M-3-7V1', stroke: 'metal', width: 1.6 },
      { d: 'M30 62V30H62', stroke: 'light', width: 2.6 },
    ],
    side: [
      { d: rect(-14, -62, 20, 124), fill: 'base', stroke: 'metal', width: 2 },
      {
        d: 'M6-50H20M6-38H14M6-26H14M6-14H14M6 0H24M6 14H14M6 26H14M6 38H14M6 50H20',
        stroke: 'light',
        width: 2,
      },
      { d: 'M-10-10L2 0L-10 10Z', fill: 'accent', motion: 'glow' },
    ],
    crest: [
      {
        d: 'M-154-8L-138-24H-52L-38-38H38L52-24H138L154-8L138 6H-138Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.6,
      },
      {
        d: 'M-128-9L-116-19H-106L-118-9ZM-106-9L-94-19H-84L-96-9ZM-84-9L-72-19H-62L-74-9ZM128-9L116-19H106L118-9ZM106-9L94-19H84L96-9ZM84-9L72-19H62L74-9Z',
        fill: 'accent',
        motion: 'glow',
      },
      { d: disc(30, 0, -16), fill: 'base', stroke: 'metal', width: 3 },
      {
        d: `${disc(17, 0, 0)}M0-38V-10M0 38V10M-38 0H-10M38 0H10`,
        stroke: 'light',
        width: 2.4,
        at: 'translate(0 -16)',
        motion: 'turn',
      },
      { d: disc(4.5, 0, -16), fill: 'accent', motion: 'glow' },
    ],
    pendant: [
      { d: 'M-96-6H96L80 12H-80Z', fill: 'base', stroke: 'metal', width: 2.2 },
      {
        d: 'M-22-2L0 10L22-2V6L0 19L-22 6ZM-22 10L0 22L22 10V18L0 31L-22 18Z',
        fill: 'accent',
        stroke: 'metal',
        width: 1,
        motion: 'glow',
      },
    ],
  },
  abyss: {
    metal: ['#f3ffe6', '#58b9a5', '#124f5c'],
    base: ['#0f5566', '#04202d'],
    accent: ['#f0ffff', '#3be8e6', '#0a6fa8'],
    body: ['#0b3a4a', '#031620'],
    outline: 'round',
    corner: [
      {
        d: 'M-14 120Q-24 78-16 48Q-34 24-16-2Q-10-20 10-18Q34-34 56-16Q84-24 130-12Q92-2 66 2Q72 22 54 32Q42 38 34 28Q32 46 18 48Q4 48 2 34Q-4 74-14 120Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.6,
      },
      {
        d: 'M62 4Q62 22 48 24Q36 22 40 12Q46 8 48 14M4 62Q20 62 24 48Q22 36 12 40Q8 46 14 48',
        stroke: 'metal',
        width: 2.2,
      },
      { d: 'M-8 92Q-16 40 6 14Q30-10 96-9', stroke: 'accent', width: 2.2, motion: 'glow' },
      { d: disc(10, 6, 4), fill: 'accent', stroke: 'light', width: 1.4, motion: 'glow' },
    ],
    side: [
      {
        d: 'M0-76Q16-50 6-28Q22-10 8 0Q22 10 6 28Q16 50 0 76Q-16 50-6 28Q-22 10-8 0Q-22-10-6-28Q-16-50 0-76Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.2,
      },
      {
        d: disc(8) + disc(5, 0, -24) + disc(5, 0, 24) + disc(3, 0, -42) + disc(3, 0, 42),
        fill: 'accent',
        stroke: 'light',
        width: 1,
        motion: 'glow',
      },
    ],
    crest: [
      {
        d: 'M-160 2Q-130-26-100-12Q-84-36-54-20Q-38-32-22-16H22Q38-32 54-20Q84-36 100-12Q130-26 160 2Q120-4 92 8Q60 2 40 14H-40Q-60 2-92 8Q-120-4-160 2Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.6,
      },
      {
        d: 'M-132-4Q-112-14-98 0Q-78-20-54-6M132-4Q112-14 98 0Q78-20 54-6',
        stroke: 'accent',
        width: 2.4,
        motion: 'glow',
      },
      {
        d: 'M-5 26V-28H-22Q-24-44-32-52Q-14-54-12-36H-5V-54L0-74L5-54V-36H12Q14-54 32-52Q24-44 22-28H5V26Z',
        fill: 'metal',
        stroke: 'metal',
        width: 1.6,
      },
      { d: disc(9, 0, -12), fill: 'accent', stroke: 'light', width: 1.4, motion: 'glow' },
    ],
    pendant: [
      {
        d: 'M-96-4Q-60-12-30-2Q-30 30 0 36Q30 30 30-2Q60-12 96-4Q60 4 42 8Q34 44 0 48Q-34 44-42 8Q-60 4-96-4Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.2,
      },
      { d: 'M0 34V-4M0 34L-14 4M0 34L14 4', stroke: 'metal', width: 1.8 },
      { d: disc(7, 0, 6), fill: 'accent', stroke: 'light', width: 1.2, motion: 'glow' },
    ],
  },
  cosmos: {
    metal: ['#ffffff', '#a79bd8', '#3f3478'],
    base: ['#2f2766', '#0a0820'],
    accent: ['#ffffff', '#b58cff', '#4b2bd0'],
    body: ['#1e1746', '#070514'],
    outline: 'round',
    corner: [
      {
        d: 'M-16 104Q-20-20 104-16Q62-8 44 4Q40 40 4 44Q-8 62-16 104Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.4,
      },
      { d: 'M-8 128Q-6 0 128-8M8 76Q16 16 76 8', stroke: 'metal', width: 1.4 },
      { d: disc(14, 8, 8), fill: 'accent', stroke: 'light', width: 1.3, motion: 'glow' },
      { d: 'M-18 22Q-12 30 14 14T34-10Q30-18 4-2T-18 22Z', stroke: 'metal', width: 2.4 },
      { d: star(4, 8, 2), fill: 'light', at: 'translate(84 -3)' },
      { d: star(4, 8, 2), fill: 'light', at: 'translate(-3 84)' },
    ],
    side: [
      { d: 'M8-70Q-22-34-22 0T8 70Q-6 34-6 0T8-70Z', fill: 'base', stroke: 'metal', width: 2.2 },
      {
        d: star(4, 24, 6),
        fill: 'accent',
        stroke: 'light',
        width: 1.2,
        at: 'translate(3 0)',
        motion: 'glow',
      },
    ],
    crest: [
      {
        d: 'M-150 2Q-80-30 0-30T150 2Q80-10 52 8H-52Q-80-10-150 2Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.4,
      },
      { d: 'M-120-5Q-70-20-38-18M120-5Q70-20 38-18', stroke: 'metal', width: 1.5 },
      { d: disc(25, 0, -22), fill: 'accent', stroke: 'light', width: 1.5, motion: 'glow' },
      { d: 'M-50-4Q-60-18 0-28T50-40Q60-26 0-14T-50-4Z', stroke: 'light', width: 2.6 },
      { d: star(4, 11, 2.5), fill: 'light', at: 'translate(-88 -18)', motion: 'glow' },
      { d: star(4, 11, 2.5), fill: 'light', at: 'translate(88 -18)', motion: 'glow' },
    ],
    pendant: [
      { d: 'M-90-4Q0 34 90-4Q0 14-90-4Z', fill: 'base', stroke: 'metal', width: 2.2 },
      {
        d: star(8, 20, 7),
        fill: 'accent',
        stroke: 'light',
        width: 1.2,
        at: 'translate(0 14)',
        motion: 'glow',
      },
    ],
  },
  arcade: {
    metal: ['#fff6a8', '#ffb52b', '#b3481b'],
    base: ['#3a50e0', '#1a1f74'],
    accent: ['#ffffff', '#ff5d9e', '#b31667'],
    body: ['#232a8a', '#0d0f3a'],
    outline: 'pixel',
    corner: [
      {
        d: 'M-16-16H96V-4H72V8H48V20H32V32H20V48H8V72H-4V96H-16Z',
        fill: 'base',
        stroke: 'metal',
        width: 4,
      },
      {
        d: `${rect(-4, -4, 12, 12)}${rect(56, -10, 8, 8)}${rect(72, -10, 8, 8)}${rect(-10, 56, 8, 8)}${rect(-10, 72, 8, 8)}`,
        fill: 'metal',
      },
      {
        d: `${rect(12, 0, 24, 8)}${rect(0, 12, 8, 24)}${rect(12, 12, 8, 8)}`,
        fill: 'accent',
        motion: 'glow',
      },
    ],
    side: [
      { d: 'M-12-48H4V-36H12V36H4V48H-12Z', fill: 'base', stroke: 'metal', width: 4 },
      {
        d: `${rect(-6, -28, 8, 8)}${rect(-6, -4, 8, 8)}${rect(-6, 20, 8, 8)}`,
        fill: 'accent',
        motion: 'glow',
      },
      { d: `${rect(-6, -16, 8, 8)}${rect(-6, 8, 8, 8)}`, fill: 'metal' },
    ],
    crest: [
      {
        d: 'M-120-12H-96V-24H-48V-36H48V-24H96V-12H120V4H96V12H-96V4H-120Z',
        fill: 'base',
        stroke: 'metal',
        width: 4,
      },
      {
        d: `${rect(-88, -12, 8, 8)}${rect(-72, -12, 8, 8)}${rect(64, -12, 8, 8)}${rect(80, -12, 8, 8)}`,
        fill: 'metal',
      },
      {
        d: 'M-28-48H-20V-40H-12V-32H-4V-56H4V-32H12V-40H20V-48H28V-8H-28Z',
        fill: 'metal',
        stroke: 'base',
        width: 3,
      },
      {
        d: `${rect(-4, -26, 8, 8)}${rect(-20, -20, 8, 8)}${rect(12, -20, 8, 8)}`,
        fill: 'accent',
        motion: 'glow',
      },
    ],
    pendant: [
      { d: 'M-72-8H72V4H48V12H-48V4H-72Z', fill: 'base', stroke: 'metal', width: 4 },
      {
        d: 'M-20 0H-8V6H8V0H20V14H14V22H6V30H-6V22H-14V14H-20Z',
        fill: 'accent',
        stroke: 'light',
        width: 2,
        motion: 'glow',
      },
    ],
  },
  frontier: {
    metal: ['#ffe2b0', '#b0713c', '#4a2712'],
    base: ['#6b4124', '#241208'],
    accent: ['#fff4cf', '#ffa13d', '#a8431a'],
    body: ['#40261a', '#140b07'],
    outline: 'square',
    corner: [
      {
        d: 'M-18 110L-14-18H124L118-2L60 4L40 20L20 40L4 60L-2 104Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.8,
      },
      { d: 'M-8 90L-6-8H100L56-2L34 14L14 34L-2 56Z', stroke: 'metal', width: 1.4 },
      {
        d: star(5, 22, 9),
        fill: 'metal',
        stroke: 'light',
        width: 1.2,
        at: 'translate(9 9) rotate(-45)',
        motion: 'glow',
      },
      {
        d:
          disc(4, 62, -8) +
          disc(4, 84, -9) +
          disc(4, 106, -10) +
          disc(4, -9, 62) +
          disc(4, -10, 84),
        fill: 'metal',
      },
    ],
    side: [
      { d: 'M-16-58L8-62L10 60L-14 62Z', fill: 'base', stroke: 'metal', width: 2.2 },
      {
        d: 'M-10-32L4-40M-10-16L4-24M-10 0L4-8M-10 16L4 8M-10 32L4 24M-10 48L4 40',
        stroke: 'metal',
        width: 2.4,
      },
      { d: disc(4, -3, -50) + disc(4, -2, 54), fill: 'metal' },
    ],
    crest: [
      { d: 'M-142-16L144-20L150 4L-148 8Z', fill: 'base', stroke: 'metal', width: 2.8 },
      { d: 'M-128-4L-60-8M128-8L62-6M-120-10L-84-11M120 0L80 1', stroke: 'metal', width: 1.4 },
      {
        d: 'M-20-32Q-64-30-92-66Q-104-34-72-16Q-48-4-24-10L-14 12L-10 30H10L14 12L24-10Q48-4 72-16Q104-34 92-66Q64-30 20-32Q0-42-20-32Z',
        fill: 'metal',
        stroke: 'metal',
        width: 1.6,
      },
      { d: 'M-16-14L-4-6L-8 2L-16-4ZM16-14L4-6L8 2L16-4Z', fill: 'accent', motion: 'glow' },
      { d: 'M-5 20L0 8L5 20Z', fill: 'base' },
    ],
    pendant: [
      { d: 'M-88-8L90-6L84 10L-82 8Z', fill: 'base', stroke: 'metal', width: 2.2 },
      {
        d: 'M-20-4Q-26 32 0 36Q26 32 20-4H11Q16 24 0 26Q-16 24-11-4Z',
        fill: 'metal',
        stroke: 'light',
        width: 1.1,
        motion: 'glow',
      },
    ],
  },
  classic: {
    metal: ['#f2eeff', '#9488c8', '#3c3468'],
    base: ['#3a2f6c', '#120e26'],
    accent: ['#fff6d6', '#ffc24a', '#b0641a'],
    body: ['#231c46', '#0b0818'],
    outline: 'round',
    corner: [
      {
        d: 'M-14 90V4Q-14-14 4-14H90L66-2H22Q-2-2-2 22V66Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.4,
      },
      { d: 'M10 54V26Q10 10 26 10H54', stroke: 'metal', width: 2 },
      {
        d: 'M0-9L9 0L0 9L-9 0Z',
        fill: 'accent',
        stroke: 'light',
        width: 1.2,
        at: 'translate(3 3)',
        motion: 'glow',
      },
    ],
    side: [
      {
        d: 'M0-46L9-14L14 0L9 14L0 46L-9 14L-14 0L-9-14Z',
        fill: 'base',
        stroke: 'metal',
        width: 2,
      },
      { d: 'M0-11L7 0L0 11L-7 0Z', fill: 'accent', stroke: 'light', width: 1.1, motion: 'glow' },
    ],
    crest: [
      {
        d: 'M-120 0L-88-16H-40L-22-34H22L40-16H88L120 0L84 6H36L20 18H-20L-36 6H-84Z',
        fill: 'base',
        stroke: 'metal',
        width: 2.6,
      },
      { d: 'M-94-5H-46M94-5H46', stroke: 'metal', width: 1.6 },
      {
        d: star(5, 23, 10),
        fill: 'accent',
        stroke: 'light',
        width: 1.4,
        at: 'translate(0 -10)',
        motion: 'glow',
      },
    ],
    pendant: [
      { d: 'M-70-4H70L40 8H16L0 24L-16 8H-40Z', fill: 'base', stroke: 'metal', width: 2 },
      { d: 'M0-1L7 7L0 15L-7 7Z', fill: 'accent', motion: 'glow' },
    ],
  },
};
