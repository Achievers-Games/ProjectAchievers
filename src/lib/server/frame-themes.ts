import type { CardFrameTheme } from '#lib/card-frame';
import { frameThemeOf } from '#lib/card-theme';
import { db } from './db';

const STEAM_APP = /\/apps\/(\d+)\//;

/**
 * Le cadre de chaque jeu. Une version PSN ou Xbox n'a pas d'étiquettes Steam : elle prend celles de
 * sa version Steam, pour que toutes les versions d'un jeu portent le même cadre.
 */
export async function frameThemes(gameIds: string[]) {
  const themes = new Map<string, CardFrameTheme>();
  if (!gameIds.length) return themes;
  const select = { familyKey: true, platform: true, platformGameId: true, tags: true } as const;
  const games = await db.game.findMany({
    where: { id: { in: gameIds } },
    select: { ...select, id: true, headerUrl: true },
  });
  const families = games.flatMap((game) =>
    game.platform !== 'STEAM' && game.familyKey ? [game.familyKey] : [],
  );
  const siblings = families.length
    ? await db.game.findMany({
        where: { familyKey: { in: families }, platform: 'STEAM' },
        orderBy: { id: 'asc' },
        select,
      })
    : [];
  for (const game of games) {
    const steam =
      game.platform === 'STEAM'
        ? game
        : siblings
            .filter(({ familyKey }) => familyKey === game.familyKey)
            .toSorted((a, b) => b.tags.length - a.tags.length)[0];
    themes.set(
      game.id,
      frameThemeOf({
        steamAppId: steam?.platformGameId ?? STEAM_APP.exec(game.headerUrl ?? '')?.[1],
        tags: steam?.tags.length ? steam.tags : game.tags,
      }),
    );
  }
  return themes;
}
