import type { CardFrameTheme } from './card-frame';
import { CARD_CATALOGUE, CARD_DRAFTS } from './card-catalogue';
import chosen from './card-frame-games.json';

/**
 * Range chaque jeu dans une catégorie de cadre d'après ses étiquettes Steam, les plus votées pesant
 * plus. Un jeu mal rangé se corrige dans `card-frame-games.json`, par numéro Steam.
 */
const TAG_WEIGHTS: Partial<Record<CardFrameTheme, Record<number, number>>> = {
  underworld: {
    9541: 5, // Demons
    16094: 3, // Mythology
    1646: 2.5, // Hack and Slash
    4046: 1.5, // Dragons
    42804: 1.6, // Action Roguelike
    3959: 0.8, // Roguelite
    1716: 0.8, // Roguelike
    1720: 1.3, // Dungeon Crawler
    1023537: 3, // Boomer Shooter
    4777: 2.5, // Spectacle fighter
    3955: 2.5, // Character Action Game
    723991: 1.5, // Bullet Heaven
    11333: 1.5, // Villain Protagonist
  },
  forest: {
    30358: 3.5, // Nature
    97376: 3, // Cozy
    1654: 2, // Relaxing
    87918: 4, // Farming Sim
    10235: 2, // Life Sim
    4726: 1.5, // Cute
    552282: 3, // Wholesome
    22602: 3, // Agriculture
    4520: 3, // Farming
    9626: 3, // Animals
    17894: 4, // Cats
    1637: 3, // Dogs
    9564: 3, // Hunting
    5160: 4, // Dinosaurs
    916648: 2.5, // Creature Collector
    5411: 1.5, // Beautiful
    15564: 2, // Fishing
    3810: 0.8, // Sandbox
    1702: 0.8, // Crafting
    5350: 0.8, // Family Friendly
    220585: 1.2, // Colony Sim
  },
  maple: {
    10617: 8, // Samurai
    1688: 7, // Ninja
    6915: 4, // Martial Arts
    25959: 8, // Wuxia
    760247: 8, // Xianxia
    4085: 2.2, // Anime
    4434: 3, // JRPG
    31579: 3, // Otome
    323922: 5, // Musou
    3799: 1.6, // Visual Novel
    4608: 1.2, // Swordplay
    4736: 1.5, // 2D Fighter
    6506: 2, // 3D Fighter
  },
  laboratory: {
    3942: 2, // Sci-fi
    5794: 5, // Science
    5752: 3, // Robots
    4821: 4, // Mechs
    4295: 2, // Futuristic
    7926: 4, // Artificial Intelligence
    255534: 3, // Automation
    1664: 1.4, // Puzzle
    5432: 4, // Programming
    3968: 1.3, // Physics
    6625: 2, // Time Manipulation
    9204: 1.5, // Immersive Sim
    6129: 1.2, // Logic
    8013: 4, // Software
    87: 4, // Utilities
    4137: 3, // Transhumanism
    10679: 1.5, // Time Travel
    7332: 0.8, // Base Building
    1777: 3, // Steampunk
  },
  neon: {
    4115: 7, // Cyberpunk
    5030: 2, // Dystopian
    699: 4, // Racing
    1644: 2.5, // Driving
    1100687: 4, // Automobile Sim
    701: 3, // Sports
    1254546: 4, // Football (Soccer)
    5055: 1, // eSports
    620519: 3, // Hero Shooter
    1671: 4, // Superhero
    1752: 4, // Rhythm
    1621: 2.5, // Music
    61357: 4, // Electronic Music
    5547: 2, // Arena Shooter
    6052: 2, // Noir
    5502: 4, // Hacking
    11104: 2, // Vehicular Combat
    4102: 4, // Combat Racing
    6378: 2, // Crime
    4036: 1, // Parkour
    7743: 3, // 1980s
    1751: 2.5, // Comic Book
    1680: 2, // Heist
    1753: 4, // Skateboarding
    16250: 2, // Gambling
  },
  kingdom: {
    4172: 4, // Medieval
    1684: 2.2, // Fantasy
    4057: 2.2, // Magic
    4046: 3, // Dragons
    29482: 3, // Souls-like
    4604: 3, // Dark Fantasy
    4474: 3, // CRPG
    10695: 2, // Party-Based RPG
    3987: 2.2, // Historical
    4608: 1.5, // Swordplay
    122: 1, // RPG
    1645: 1.5, // Tower Defense
    4364: 2.5, // Grand Strategy
    1670: 2.5, // 4X
    6054: 4, // Elves
    4535: 3, // Dwarves
    11634: 4, // Vikings
    1628: 1.5, // Metroidvania
    4328: 1.5, // City Builder
    1718: 2.5, // MOBA
    17305: 1.5, // Strategy RPG
    21725: 1.5, // Tactical RPG
    1741: 1, // Turn-Based Strategy
    1676: 1, // RTS
    6948: 4, // Rome
    1084988: 1.5, // Auto Battler
    1666: 1.5, // Card Game
    4184: 3, // Chess
    17389: 2, // Tabletop
    1770: 2, // Board Game
    1754: 1, // MMORPG
  },
  shadow: {
    1667: 4, // Horror
    1721: 4, // Psychological Horror
    3978: 4, // Survival Horror
    42089: 3, // Jump Scare
    1659: 4, // Zombies
    7432: 4, // Lovecraftian
    12686: 4, // Vampires
    4342: 1.2, // Dark
    3952: 3, // Gothic
    10808: 2, // Supernatural
    4064: 2, // Thriller
    52406: 3, // Cult
    17015: 4, // Werewolves
    4345: 1, // Gore
    5716: 1, // Mystery
    5613: 1.5, // Detective
    745697: 2, // Social Deduction
    4604: 0.6, // Dark Fantasy
  },
  tactical: {
    4168: 4, // Military
    1678: 3, // War
    4150: 5, // World War II
    5382: 5, // World War I
    1663: 2.2, // FPS
    1708: 1.5, // Tactical
    1687: 1.8, // Stealth
    13276: 5, // Tanks
    7423: 4, // Sniper
    1199779: 3, // Extraction Shooter
    176981: 3, // Battle Royale
    1776: 3, // Espionage
    97070: 2, // Assassins
    5179: 4, // Cold War
    1774: 1.4, // Shooter
    3814: 1.2, // Third-Person Shooter
    4684: 4, // Wargame
    4637: 1.2, // Top-Down Shooter
    5765: 2, // Gun Customization
    37799: 5, // Combat Flight Simulator
    15045: 3, // Flight
    5673: 1.5, // Modern
  },
  abyss: {
    9157: 9, // Underwater
    19780: 9, // Submarine
    1681: 8, // Pirates
    6910: 7, // Naval
    4994: 7, // Naval Combat
    13577: 8, // Sailing
    15564: 4, // Fishing
  },
  cosmos: {
    1755: 4, // Space
    16598: 7, // Space Sim
    1673: 3, // Aliens
    4291: 5, // Spaceships
    6702: 6, // Mars
    3942: 1.2, // Sci-fi
    4835: 2, // 6DOF
    3834: 0.3, // Exploration
  },
  arcade: {
    3964: 3.2, // Pixel Graphics
    4004: 2.5, // Retro
    1625: 2.2, // Platformer
    5379: 2.2, // 2D Platformer
    1773: 2.2, // Arcade
    3877: 2.5, // Precision Platformer
    5395: 3, // 3D Platformer
    7178: 2.5, // Party Game
    7108: 2.5, // Party
    4195: 1.2, // Cartoony
    4562: 1.5, // Cartoon
    4136: 1, // Funny
    1719: 1, // Comedy
    597: 1, // Casual
    615955: 3, // Idler
    560542: 3, // Incremental
    5154: 2, // Score Attack
    3916: 1.5, // Old School
    4158: 2, // Beat 'em up
    4736: 1.5, // 2D Fighter
    5652: 2, // Collectathon
    10397: 2, // Memes
    5537: 1.8, // Puzzle Platformer
    6621: 4, // Pinball
    8093: 2, // Minigames
    7368: 0.7, // Local Multiplayer
    32322: 1.2, // Deckbuilding
  },
  frontier: {
    1647: 9, // Western
    3835: 4, // Post-apocalyptic
    353880: 2.5, // Looter Shooter
    1100689: 1.2, // Open World Survival Craft
    1662: 1, // Survival
    6041: 4, // Horses
    7622: 4, // Offroad
    198913: 3, // Motorbike
    1616: 3, // Trains
    5981: 2, // Mining
    10383: 2.5, // Transportation
    11104: 2, // Vehicular Combat
    1695: 0.5, // Open World
  },
};
/** En dessous, les étiquettes ne disent rien de net : le jeu garde le cadre Achievers. */
const CLEAR_ENOUGH = 1.5;

const CHOSEN = new Map<string, CardFrameTheme>(
  Object.entries(chosen).flatMap(([theme, games]) =>
    Object.keys(games).map((id): [string, CardFrameTheme] => [id, theme as CardFrameTheme]),
  ),
);

export function frameThemeOf({
  steamAppId,
  tags = [],
}: {
  steamAppId?: string | null;
  tags?: readonly number[];
}): CardFrameTheme {
  const fixed = steamAppId ? CHOSEN.get(steamAppId) : undefined;
  if (fixed) return fixed;
  let best: CardFrameTheme = 'classic';
  let bestScore = CLEAR_ENOUGH;
  for (const [theme, weights] of Object.entries(TAG_WEIGHTS)) {
    const score = tags.reduce(
      (sum, tag, rank) => sum + (weights[tag] ?? 0) * (1 - (0.6 * rank) / tags.length),
      0,
    );
    if (score > bestScore) {
      best = theme as CardFrameTheme;
      bestScore = score;
    }
  }
  return best;
}

/** Le jeu de chaque dossier de cartes, pour donner un cadre à celles qui n'en déclarent pas. */
const FOLDERS = new Map(
  [...CARD_CATALOGUE, ...CARD_DRAFTS].flatMap((game) =>
    [game, ...(game.illustrations ?? [])].flatMap(({ editions }) =>
      Object.values(editions).map((folder): [string, string] => [folder, game.steamAppId]),
    ),
  ),
);

/** Le cadre d'une carte animée, d'après son dossier (`/cartes/<dossier>/…` ou `/_proto/<dossier>/`). */
export const frameThemeOfCard = (assetPath: string) =>
  frameThemeOf({ steamAppId: FOLDERS.get(assetPath.split('/')[2] ?? '') });
