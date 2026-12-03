import type { AchievementInput, UnlockInput } from './store';

export interface XboxTitle {
  titleId: string;
  name: string;
  displayImage?: string;
  devices?: string[];
  achievement?: {
    currentAchievements?: number;
    totalAchievements?: number;
    currentGamerscore?: number;
    totalGamerscore?: number;
  };
  titleHistory?: { lastTimePlayed?: string };
}

export interface XboxAchievement {
  id: string;
  name: string;
  description?: string;
  lockedDescription?: string;
  isSecret?: boolean;
  progressState?: string;
  progression?: { timeUnlocked?: string };
  mediaAssets?: { url?: string }[];
  rarity?: { currentPercentage?: number };
  rewards?: { type?: string; value?: string }[];
}

/** Les jeux Xbox 360 ont leur propre format, à la version 1 du service. */
export interface Xbox360Achievement {
  id: number | string;
  name: string;
  description?: string;
  lockedDescription?: string;
  isSecret?: boolean;
  gamerscore?: number;
  timeUnlocked?: string;
}

export function mapXboxAchievement(a: XboxAchievement): AchievementInput {
  const gamerscore = Number(a.rewards?.find((r) => r.type === 'Gamerscore')?.value ?? 0);
  return {
    platformAchievementId: a.id,
    name: a.name,
    description: a.description || a.lockedDescription || '',
    iconUrl: a.mediaAssets?.[0]?.url,
    hidden: a.isSecret ?? false,
    trophyType: 'ACHIEVEMENT',
    globalRarity: a.rarity?.currentPercentage ?? null,
    points: gamerscore,
  };
}

export const mapXbox360Achievement = (a: Xbox360Achievement): AchievementInput => ({
  platformAchievementId: String(a.id),
  name: a.name,
  description: a.description || a.lockedDescription || '',
  hidden: a.isSecret ?? false,
  trophyType: 'ACHIEVEMENT',
  points: a.gamerscore ?? 0,
});

/** Un succès sans date reprend celle du dernier lancement du jeu : il reste compté. */
export function xboxUnlocks(list: XboxAchievement[], fallback: Date): UnlockInput[] {
  return list
    .filter((a) => a.progressState?.toLowerCase() === 'achieved')
    .map((a) => ({
      platformAchievementId: a.id,
      unlockedAt: a.progression?.timeUnlocked ? new Date(a.progression.timeUnlocked) : fallback,
    }));
}

/** TitleHub laisse parfois le total à zéro sur les jeux récents : tout indice de succès suffit. */
export const hasAchievements = ({ achievement }: XboxTitle) =>
  Boolean(
    achievement?.totalAchievements ||
    achievement?.currentAchievements ||
    achievement?.totalGamerscore ||
    achievement?.currentGamerscore,
  );

/** Microsoft donne ces images en http et en très grand : le navigateur doit les réécrire. */
export function xboxImage(url: string | undefined) {
  if (!url) return url;
  const secure = url.replace(/^http:/, 'https:');
  return secure.includes('store-images.s-microsoft.com') && !secure.includes('?')
    ? `${secure}?w=920`
    : secure;
}

export interface XboxStats {
  statlistscollection?: {
    stats?: { titleid?: string | number; name?: string; value?: unknown }[];
  }[];
}

/** Minutes jouées par titre, telles que les rend le service des statistiques Xbox. */
export function xboxMinutes(data: XboxStats): Map<string, number> {
  const minutes = new Map<string, number>();
  for (const list of data.statlistscollection ?? []) {
    for (const stat of list.stats ?? []) {
      if (stat.name !== 'MinutesPlayed' || stat.titleid === undefined) continue;
      // Un jeu jamais lancé sur ce compte rend une valeur absente : il ne compte pas.
      if (stat.value === undefined || stat.value === null || stat.value === '') continue;
      const value = Number(stat.value);
      if (!Number.isInteger(value) || value < 0 || value > 2_147_483_647) continue;
      const titleId = String(stat.titleid);
      minutes.set(titleId, Math.max(minutes.get(titleId) ?? 0, value));
    }
  }
  return minutes;
}
