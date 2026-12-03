import { retroGet } from '../providers/retro';
import type { RetroGameSummary, RetroGame } from './retro-data';

const PAGE = 500;

export async function fetchGames(ulid: string) {
  const games = new Map<number, RetroGameSummary>();
  for (let offset = 0; ;) {
    const response = await retroGet('API_GetUserCompletionProgress.php', {
      u: ulid,
      c: PAGE,
      o: offset,
    });
    if (!response.ok) throw new Error(`RetroAchievements a répondu ${response.status}`);
    const page = (await response.json()) as { Total?: number; Results?: RetroGameSummary[] };
    if (!Array.isArray(page.Results))
      throw new Error('RetroAchievements : liste de jeux indisponible');
    if (!page.Results.length) {
      if (typeof page.Total === 'number' && offset < page.Total)
        throw new Error('RetroAchievements : pagination incomplète');
      return [...games.values()];
    }
    const before = games.size;
    for (const game of page.Results) games.set(game.GameID, game);
    if (games.size === before) throw new Error('RetroAchievements : pagination sans progression');
    offset += page.Results.length;
    if (typeof page.Total === 'number' ? offset >= page.Total : page.Results.length < PAGE)
      return [...games.values()];
  }
}

export async function fetchGame(ulid: string, gameId: number) {
  const response = await retroGet('API_GetGameInfoAndUserProgress.php', { u: ulid, g: gameId });
  if (!response.ok) throw new Error(`RetroAchievements a répondu ${response.status}`);
  const detail = (await response.json()) as RetroGame | null;
  if (
    !detail?.Achievements ||
    typeof detail.Achievements !== 'object' ||
    Array.isArray(detail.Achievements) ||
    !Object.keys(detail.Achievements).length
  ) {
    throw new Error('RetroAchievements : catalogue de succès indisponible');
  }
  return detail;
}
