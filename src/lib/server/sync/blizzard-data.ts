import type { Locale } from '#lib/paraglide/runtime';
import type { AchievementInput, UnlockInput } from './store';

export const WOW_GAME = 'wow';
export const SC2_GAME = 'sc2';

export const CATALOG_MAX_AGE = 7 * 86_400_000;
/** Les serveurs européens : le catalogue est le même partout. */
export const SC2_REGION = 2;

export const WOW_NAME = 'World of Warcraft';
export const SC2_NAME = 'StarCraft II';

/** Battle.net ne donne pas d'image de jeu : les visuels officiels des sites de Blizzard. */
export const ART = 'https://blz-contentstack-images.akamaized.net/v3/assets/blt9c12f249ac15c7ec';
export const WOW_IMAGE = `${ART}/bltb5a24e5ab1e2cfb0/6a88e3589b942efdb6f74110/wow-thumbnail-homepage.jpg`;
export const SC2_IMAGE = `${ART}/bltbe2068a317e02d9f/6966bac0fb2fd910dbda4a26/og_image.webp`;

/** Blizzard ne traduit pas ces succès en japonais : l'anglais y remplace le français stocké. */
export const LOCALES: Record<Exclude<Locale, 'fr'>, string> = {
  en: 'en_GB',
  de: 'de_DE',
  es: 'es_ES',
  'pt-BR': 'pt_BR',
  ru: 'ru_RU',
  'zh-CN': 'zh_CN',
  ja: 'en_GB',
};
export const BASE_LOCALE = 'fr_FR';

export type Texts = Record<string, string>;

export interface WowEarned {
  id: number;
  completed_timestamp?: number;
}

export interface Sc2Earned {
  achievementId: string;
  completionDate?: number;
  isComplete?: boolean;
}

export interface Sc2Achievement {
  id: string;
  title: string;
  description?: string;
  imageUrl?: string;
  points?: number;
}

/** Le champ `criteria` peut dire « non terminé » sur un succès daté : seule la date compte. */
export const wowUnlocks = (achievements: WowEarned[]): UnlockInput[] =>
  achievements.flatMap((a) =>
    a.completed_timestamp
      ? [{ platformAchievementId: String(a.id), unlockedAt: new Date(a.completed_timestamp) }]
      : [],
  );

export const sc2Unlocks = (achievements: Sc2Earned[]): UnlockInput[] =>
  achievements.flatMap((a) =>
    a.isComplete && a.completionDate
      ? [
          {
            platformAchievementId: a.achievementId,
            unlockedAt: new Date(a.completionDate * 1000),
          },
        ]
      : [],
  );

/** Réunit plusieurs personnages en un seul joueur : un succès garde sa première date. */
export function mergeUnlocks(lists: UnlockInput[][]): UnlockInput[] {
  const merged = new Map<string, Date>();
  for (const { platformAchievementId: id, unlockedAt } of lists.flat()) {
    const known = merged.get(id);
    if (!known || unlockedAt < known) merged.set(id, unlockedAt);
  }
  return [...merged].map(([platformAchievementId, unlockedAt]) => ({
    platformAchievementId,
    unlockedAt,
  }));
}

/** Noms techniques de Blizzard, repérés en anglais : « Day9VoicePackPurchase », « Nova Criteria 1 ». */
const SC2_INTERNAL =
  /Criteria \d|%userName%|Achievement\/|_|Temp Tournament|Global Invitational|[a-z][A-Z]/;
/** Les vrais noms où deux majuscules se suivent ainsi. */
const SC2_BRANDS =
  /StarCraft|StarJeweled|WarCraft|BlizzCon|DreamHack|HotS|LotV|WoL|MinedCraft|StarTours/g;

/**
 * Le catalogue mêle les succès à des récompenses internes (portraits, achats, à zéro point),
 * et certaines fiches ont le titre d'une autre : une vraie fiche a un titre court, sans point
 * final, et une description rédigée en phrase. Comparé au wiki StarCraft : 623 fiches gardées
 * y figurent, les hauts faits à zéro point restent écartés car trop mêlés aux achats.
 */
export function isRealSc2Achievement({ title, description = '', points }: Sc2Achievement) {
  const text = `${title} ${description}`.replace(SC2_BRANDS, '');
  return (
    Boolean(points) &&
    !SC2_INTERNAL.test(text) &&
    !/[a-z]\.$/.test(title) &&
    !/^[a-z]+\d+$/.test(title) &&
    (/[.!?"”)]$/.test(description.trim()) || description.trim().split(/\s+/).length >= 6)
  );
}

export const mapSc2Achievement = (a: Sc2Achievement): AchievementInput => ({
  platformAchievementId: a.id,
  name: a.title,
  description: a.description ?? '',
  iconUrl: a.imageUrl ?? null,
  iconLockedUrl: a.imageUrl ?? null,
  hidden: false,
  trophyType: 'ACHIEVEMENT',
  points: a.points ?? 0,
});
