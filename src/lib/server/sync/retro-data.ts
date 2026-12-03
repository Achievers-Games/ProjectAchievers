import { RETRO_MEDIA } from '../providers/retro';
import type { AchievementInput } from './store';

export interface RetroGameSummary {
  GameID: number;
  Title: string;
  ImageIcon?: string;
  ConsoleID?: number;
  MaxPossible: number;
  NumAwardedHardcore: number;
  MostRecentAwardedDate?: string | null;
}

export interface RetroAchievement {
  ID: number;
  Title: string;
  Description?: string;
  Points?: number;
  BadgeName?: string;
  NumAwardedHardcore?: number;
  DateEarnedHardcore?: string;
}

export interface RetroGame {
  ImageIcon?: string;
  ImageTitle?: string;
  NumDistinctPlayersHardcore?: number;
  Achievements?: Record<string, RetroAchievement>;
}

export function mapRetroAchievement(a: RetroAchievement, players: number): AchievementInput {
  return {
    platformAchievementId: String(a.ID),
    name: a.Title,
    description: a.Description ?? '',
    iconUrl: a.BadgeName ? `${RETRO_MEDIA}/Badge/${a.BadgeName}.png` : null,
    iconLockedUrl: a.BadgeName ? `${RETRO_MEDIA}/Badge/${a.BadgeName}_lock.png` : null,
    hidden: false,
    trophyType: 'ACHIEVEMENT',
    globalRarity: players > 0 ? ((a.NumAwardedHardcore ?? 0) / players) * 100 : null,
    points: a.Points ?? 0,
  };
}

/** Le mode hardcore interdit sauvegardes d'état et triche : seul lui compte sur le site. */
export const retroUnlocks = (achievements: RetroAchievement[]) =>
  achievements.flatMap((a) =>
    a.DateEarnedHardcore
      ? [
          {
            platformAchievementId: String(a.ID),
            unlockedAt: new Date(`${a.DateEarnedHardcore.replace(' ', 'T')}Z`),
          },
        ]
      : [],
  );
