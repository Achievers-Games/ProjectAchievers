import { logger } from '#lib/logger';
import { db } from './db';

const log = logger('Score');

/**
 * Recompte les succès par rareté de tous les jeux possédés et corrige ceux qui diffèrent. Les
 * déclencheurs de la base les tiennent à jour (migration `score_counts`) : une correction ici veut
 * dire qu'une écriture leur a échappé. Rend le nombre de jeux corrigés.
 */
export async function repairScoreCounts() {
  const repaired = await db.$executeRaw`
    WITH counted AS (
      SELECT ua."userId", a."gameId", achievement_rarity_class(a."globalRarity") AS class
      FROM "UserAchievement" ua
      JOIN "Achievement" a ON a.id = ua."achievementId"
    ), counts AS (
      SELECT "userId", "gameId",
        count(*) FILTER (WHERE class = 'common')::int AS common,
        count(*) FILTER (WHERE class = 'uncommon')::int AS uncommon,
        count(*) FILTER (WHERE class = 'rare')::int AS rare,
        count(*) FILTER (WHERE class = 'epic')::int AS epic
      FROM counted
      GROUP BY 1, 2
    ), expected AS (
      SELECT ug."userId", ug."gameId", COALESCE(c.common, 0) AS common,
        COALESCE(c.uncommon, 0) AS uncommon, COALESCE(c.rare, 0) AS rare,
        COALESCE(c.epic, 0) AS epic
      FROM "UserGame" ug LEFT JOIN counts c USING ("userId", "gameId")
    )
    UPDATE "UserGame" ug
    SET "unlockedCommon" = e.common, "unlockedUncommon" = e.uncommon,
      "unlockedRare" = e.rare, "unlockedEpic" = e.epic
    FROM expected e
    WHERE ug."userId" = e."userId" AND ug."gameId" = e."gameId"
      AND (ug."unlockedCommon", ug."unlockedUncommon", ug."unlockedRare", ug."unlockedEpic")
        IS DISTINCT FROM (e.common, e.uncommon, e.rare, e.epic)`;
  if (repaired) log.warn('Points par jeu corrigés', { games: repaired });
  return repaired;
}

/** L'heure creuse du contrôle, une fois par jour : il relit tous les succès des joueurs. */
const CHECK_HOUR = 3;
export const nightlyScoreCheck = async (now = new Date()) =>
  now.getUTCHours() === CHECK_HOUR ? repairScoreCounts() : 0;
