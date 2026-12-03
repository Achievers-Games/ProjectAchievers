import type { XboxSession } from '../providers/xbox';
import { fetchRetry } from './errors';
import {
  mapXboxAchievement,
  mapXbox360Achievement,
  xboxUnlocks,
  xboxMinutes,
  type XboxTitle,
  type XboxAchievement,
  type Xbox360Achievement,
  type XboxStats,
} from './xbox-data';

const MAX_TITLES = 10_000;

const headers = (session: XboxSession, version: string) => ({
  Authorization: session.authorization,
  'x-xbl-contract-version': version,
  'Accept-Language': 'fr-FR',
  Accept: 'application/json',
});

export async function fetchTitles(session: XboxSession): Promise<XboxTitle[]> {
  const url = new URL(
    `https://titlehub.xboxlive.com/users/xuid(${session.xuid})/titles/titlehistory` +
      '/decoration/achievement,image',
  );
  url.searchParams.set('maxItems', String(MAX_TITLES));
  const response = await fetchRetry(url, { headers: headers(session, '2') });
  if (!response.ok) throw new Error(`TitleHub a répondu ${response.status}`);
  const data = (await response.json()) as { titles?: XboxTitle[] };
  return data.titles ?? [];
}

export async function fetchPages<T>(
  session: XboxSession,
  titleId: string,
  resource: 'achievements' | 'titleachievements' = 'achievements',
  version = '2',
) {
  const achievements: T[] = [];
  const seen = new Set<string>();
  let token: string | null = null;
  do {
    const url = new URL(
      `https://achievements.xboxlive.com/users/xuid(${session.xuid})/${resource}`,
    );
    url.searchParams.set('titleId', titleId);
    url.searchParams.set('maxItems', '200');
    if (token) url.searchParams.set('continuationToken', token);

    const response = await fetchRetry(url, { headers: headers(session, version) });
    if (!response.ok) throw new Error(`Achievements a répondu ${response.status}`);
    const page = (await response.json()) as {
      achievements?: T[];
      pagingInfo?: { continuationToken?: string | null };
    };
    achievements.push(...(page.achievements ?? []));
    token = page.pagingInfo?.continuationToken ?? null;
    if (token) {
      if (seen.has(token)) throw new Error('Xbox : pagination des succès sans progression');
      seen.add(token);
    }
  } while (token);
  return achievements;
}

export async function readTitle(session: XboxSession, titleId: string, lastPlayed: Date) {
  const list = await fetchPages<XboxAchievement>(session, titleId);
  if (list.length) {
    return {
      achievements: list.map(mapXboxAchievement),
      unlocks: xboxUnlocks(list, lastPlayed),
      states: list.map((a) => a.progressState ?? 'absent'),
    };
  }

  const [all, earned] = await Promise.all([
    // Une liste vide peut aussi être un jeu récent sans succès, inconnu de ce service.
    fetchPages<Xbox360Achievement>(session, titleId, 'titleachievements', '1'),
    fetchPages<Xbox360Achievement>(session, titleId, 'achievements', '1'),
  ]);
  // TitleHub annonce des succès : une liste manquante n'autorise pas à vider le catalogue.
  if (!all.length) throw new Error('Xbox : catalogue de succès indisponible');
  return {
    achievements: all.map(mapXbox360Achievement),
    unlocks: earned.map((a) => ({
      platformAchievementId: String(a.id),
      unlockedAt: a.timeUnlocked ? new Date(a.timeUnlocked) : lastPlayed,
    })),
    states: earned.map(() => 'Achieved'),
  };
}

export async function fetchXboxPlaytime(session: XboxSession, titleIds: string[]) {
  const response = await fetchRetry('https://userstats.xboxlive.com/batch', {
    method: 'POST',
    headers: { ...headers(session, '2'), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      arrangebyfield: 'xuid',
      xuids: [session.xuid],
      stats: titleIds.map((titleid) => ({ name: 'MinutesPlayed', titleid })),
    }),
  });
  if (!response.ok) throw new Error(`UserStats a répondu ${response.status}`);
  return xboxMinutes((await response.json()) as XboxStats);
}
