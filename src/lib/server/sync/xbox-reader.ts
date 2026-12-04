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

/** Une lecture des taux d'un jeu ne parcourt pas plus de pages. */
const MAX_RARITY_PAGES = 20;

interface XboxRarityEntry {
  id?: string | number;
  rarity?: { currentPercentage?: number };
}

/**
 * La part des joueurs qui ont chaque succès d'un jeu. Le contrat 2, celui de l'app Xbox, ne la
 * donne pas ; le contrat 4 du même appel la donne, sous une autre forme de réponse, sans être
 * documenté. Cette lecture ne sert donc qu'aux taux : une réponse inattendue rend une liste
 * vide, jamais un catalogue faux.
 */
export async function fetchTitleRarities(
  session: XboxSession,
  titleId: string,
): Promise<Map<string, number>> {
  const rates = new Map<string, number>();
  const seen = new Set<string>();
  let token: string | null = null;
  let pages = 0;
  do {
    const url = new URL(
      `https://achievements.xboxlive.com/users/xuid(${session.xuid})/achievements`,
    );
    url.searchParams.set('titleId', titleId);
    url.searchParams.set('maxItems', '1000');
    if (token) url.searchParams.set('continuationToken', token);
    const response = await fetchRetry(url, { headers: headers(session, '4') });
    if (!response.ok) throw new Error(`Taux Xbox : le service a répondu ${response.status}`);
    const page = (await response.json()) as {
      achievements?: XboxRarityEntry[];
      pagingInfo?: { continuationToken?: string | null };
    };
    pages += 1;
    for (const achievement of page.achievements ?? []) {
      const percent = achievement.rarity?.currentPercentage;
      if (achievement.id === undefined || typeof percent !== 'number') continue;
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) continue;
      rates.set(String(achievement.id), percent);
    }
    token = page.pagingInfo?.continuationToken ?? null;
    // Une pagination qui tourne en rond s'arrête : les taux déjà lus restent bons.
    if (token && seen.has(token)) break;
    if (token) seen.add(token);
  } while (token && pages < MAX_RARITY_PAGES);
  return rates;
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
