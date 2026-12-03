import type { Locale } from '#lib/paraglide/runtime';
import { KNOWN_DLC, withKnownDlc, type AchievementGroups } from '../dlc-achievements';
import { fetchRetry } from './errors';
import { steamGet } from './steam-http';
import type { AchievementInput } from './store';

export const SCHEMA_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

interface SchemaAchievement {
  name: string;
  displayName: string;
  description?: string;
  hidden: number;
  icon: string;
  icongray: string;
}

/** L'API indique encore un ancien serveur, qui n'a pas les icônes des jeux récents. */
const steamIcon = (url: string) =>
  url.replace(
    'https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/',
    'https://shared.fastly.steamstatic.com/community_assets/images/apps/',
  );

export const mapSchema = (
  achievements: SchemaAchievement[],
  rarity: Map<string, number>,
): AchievementInput[] =>
  achievements.map((a) => ({
    platformAchievementId: a.name,
    name: a.displayName || a.name,
    description: a.description ?? '',
    iconUrl: steamIcon(a.icon),
    iconLockedUrl: steamIcon(a.icongray),
    hidden: a.hidden === 1,
    trophyType: 'ACHIEVEMENT',
    globalRarity: rarity.get(a.name) ?? null,
  }));

/** `null` si Steam n'a pas répondu ; une liste vide si le jeu n'a pas de succès. */
async function fetchSchemaAchievements(appId: string | number, language: string) {
  const response = await steamGet('/ISteamUserStats/GetSchemaForGame/v2/', {
    appid: appId,
    l: language,
  });
  if (!response.ok) return null;
  const schema = (await response.json()) as {
    game?: { availableGameStats?: { achievements?: SchemaAchievement[] } };
  };
  return schema.game?.availableGameStats?.achievements ?? [];
}

export async function fetchSchema(appId: number): Promise<AchievementInput[] | null> {
  const achievements = await fetchSchemaAchievements(appId, 'french');
  if (!achievements?.length) return achievements && [];

  const [rarityResponse, community] = await Promise.all([
    steamGet('/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/', { gameid: appId }),
    steamCommunitySchema(String(appId), 'french'),
  ]);
  const rarity = new Map<string, number>();
  if (rarityResponse.ok) {
    const data = (await rarityResponse.json()) as {
      achievementpercentages?: { achievements?: { name: string; percent: number | string }[] };
    };
    for (const a of data.achievementpercentages?.achievements ?? []) {
      rarity.set(a.name, Number(a.percent));
    }
  }
  const groups = withKnownDlc(String(appId), community?.groups);
  return mapSchema(withHiddenDescriptions(achievements, community?.descriptions), rarity).map(
    (row) => ({ ...row, ...groupOf(String(appId), groups, row.platformAchievementId) }),
  );
}

const STEAM_LANGUAGES: Record<Locale, string> = {
  fr: 'french',
  en: 'english',
  es: 'spanish',
  de: 'german',
  'pt-BR': 'brazilian',
  ru: 'russian',
  'zh-CN': 'schinese',
  ja: 'japanese',
};

export async function fetchSteamTexts(appId: string, locale: Locale) {
  const achievements = await fetchSchemaAchievements(appId, STEAM_LANGUAGES[locale]);
  if (!achievements) throw new Error('GetSchemaForGame sans réponse');
  const community = achievements.some((entry) => entry.hidden && !entry.description?.trim())
    ? await steamCommunitySchema(appId, STEAM_LANGUAGES[locale])
    : null;
  const texts = withHiddenDescriptions(achievements, community?.descriptions);
  return texts.map((a) => ({
    platformAchievementId: a.name,
    name: a.displayName || a.name,
    description: a.description ?? '',
  }));
}

/** Lit le schéma JSON intégré à la page publique des succès. */
export function parseSteamPage(html: string, appId: string) {
  const descriptions = new Map<string, string>();
  const memberships: AchievementGroups = new Map();
  const result = { descriptions, groups: memberships };
  const payload = /<script\b[^>]*\bid="valve-ssr-data"[^>]*>([\s\S]*?)<\/script>/i.exec(html)?.[1];
  if (!payload) return result;

  try {
    const { renderContext } = JSON.parse(payload);
    const data = renderContext?.queryData;
    const cache = typeof data === 'string' ? JSON.parse(data) : data;
    const queries = Array.isArray(cache?.queries) ? cache.queries : [];
    const schema = queries.find((query: { queryKey?: unknown } | null) => {
      const queryKey = query?.queryKey;
      return (
        Array.isArray(queryKey) &&
        queryKey[0] === 'achievements' &&
        String(queryKey[1]) === appId &&
        queryKey[2] === 'schema_v2'
      );
    });
    const groups = schema?.state?.data?.groups;
    for (const group of Array.isArray(groups) ? groups : []) {
      if (group?.developeronly || group?.archived || group?.ispublic === false) continue;
      const membership =
        Number.isSafeInteger(group?.id) &&
        typeof group?.name === 'string' &&
        (group.id === 0 || group.name.trim())
          ? {
              groupId:
                group.id === 0 ? 'default' : `${group.dlcappid > 0 ? 'dlc' : 'set'}:${group.id}`,
              groupName: group.name,
            }
          : null;
      for (const entry of Array.isArray(group?.achievements) ? group.achievements : []) {
        if (typeof entry?.api_name !== 'string') continue;
        if (membership) memberships.set(entry.api_name, membership);
        if (
          entry.hidden === true &&
          typeof entry.description === 'string' &&
          entry.description.trim()
        ) {
          descriptions.set(entry.api_name, entry.description);
        }
      }
    }
  } catch {
    // Steam peut modifier le format de la page. Les données de l'API restent utilisables.
  }
  return result;
}

export function steamCommunitySchema(appId: string, language: string) {
  return fetchRetry(
    `https://steamcommunity.com/stats/${encodeURIComponent(appId)}/achievements/`,
    {
      headers: { Cookie: `Steam_Language=${language}` },
      signal: AbortSignal.timeout(10_000),
    },
    1,
  )
    .then(async (response) => (response.ok ? parseSteamPage(await response.text(), appId) : null))
    .catch(() => null);
}

function withHiddenDescriptions(
  achievements: SchemaAchievement[],
  descriptions?: Map<string, string>,
) {
  if (!descriptions?.size) return achievements;
  return achievements.map((entry) => {
    const description = descriptions.get(entry.name);
    return entry.hidden && !entry.description?.trim() && description
      ? { ...entry, description }
      : entry;
  });
}

/** Le groupe d'un succès. Un DLC connu suffit à dire que le reste vient du jeu de base. */
export const groupOf = (
  appId: string,
  groups: AchievementGroups | undefined,
  achievement: string,
) =>
  groups?.get(achievement) ??
  (KNOWN_DLC[appId] ? { groupId: 'default', groupName: '' } : undefined);
