import type { TrophyType } from '#prisma';
import type { Locale } from '#lib/paraglide/runtime';
import type { AchievementInput } from './store';
import { SyncError } from './errors';

/**
 * Retient le dernier lancement d'un jeu, d'après la liste des jeux joués de Sony. Une date
 * absente ou illisible ne compte pas ; la plus récente l'emporte si le jeu revient deux fois.
 */
export function noteLaunch(launched: Map<string, Date>, titleId: string, when?: string | null) {
  const at = when ? new Date(when) : null;
  if (!at || Number.isNaN(at.getTime())) return;
  if (at > (launched.get(titleId) ?? new Date(0))) launched.set(titleId, at);
}

const TROPHY_TYPES: Record<string, TrophyType> = {
  platinum: 'PLATINUM',
  gold: 'GOLD',
  silver: 'SILVER',
  bronze: 'BRONZE',
};

export function mapTrophy(trophy: {
  trophyId: number;
  trophyType: string;
  trophyName?: string;
  trophyDetail?: string;
  trophyIconUrl?: string;
  trophyHidden: boolean;
  trophyEarnedRate?: string;
}): AchievementInput {
  return {
    platformAchievementId: String(trophy.trophyId),
    name: trophy.trophyName ?? 'Trophée caché',
    description: trophy.trophyDetail ?? '',
    iconUrl: trophy.trophyIconUrl,
    hidden: trophy.trophyHidden,
    trophyType: TROPHY_TYPES[trophy.trophyType] ?? 'BRONZE',
    globalRarity: trophy.trophyEarnedRate ? Number(trophy.trophyEarnedRate) : null,
  };
}

const PRIVATE_TROPHIES = 2240526;

/** psn-api renvoie certaines erreurs de Sony comme une réponse normale. */
export function assertPsnResponse(response: object) {
  const { error } = response as { error?: { code?: number; message?: string } };
  if (!error) return;
  if (error.code === PRIVATE_TROPHIES) {
    throw new SyncError('sync_psn_private');
  }
  throw new Error(`PSN a répondu ${error.code} : ${error.message}`);
}

export const PSN_LANGUAGES: Record<Locale, string> = {
  fr: 'fr-FR',
  en: 'en-US',
  es: 'es-ES',
  de: 'de-DE',
  'pt-BR': 'pt-BR',
  ru: 'ru-RU',
  'zh-CN': 'zh-Hans',
  ja: 'ja-JP',
};
