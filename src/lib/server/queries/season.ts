import { Prisma } from '#prisma';
import { RARITY_POINTS, SEASON, seasonState, type Season } from '#lib/season';
import { db } from '../db';
import { rankedUser } from './shared';

/** Jeux du joueur qui compteront : ceux où il a un succès d'avant la saison. */
export async function seasonStartedGames(userId: string, season = SEASON) {
  if (seasonState(season) === 'ended') return new Set<string>();
  const rows = await db.achievement.findMany({
    where: { unlocks: { some: { userId, unlockedAt: { lt: season.startsAt } } } },
    distinct: ['gameId'],
    select: { gameId: true },
  });
  return new Set(rows.map((row) => row.gameId));
}

/** Une rafale ne prouve pas une partie jouée pendant la saison : elle ne rapporte rien. */
function seasonUnlocks({ startsAt, endsAt, burstPerSecond, burstPerMinute }: Season) {
  return Prisma.sql`
    SELECT ua."userId", a."gameId", a."globalRarity",
           count(*) OVER (
             PARTITION BY ua."userId", a."gameId", date_trunc('second', ua."unlockedAt")
           ) >= ${burstPerSecond}::int
           OR count(*) OVER (
             PARTITION BY ua."userId", a."gameId", date_trunc('minute', ua."unlockedAt")
           ) >= ${burstPerMinute}::int AS burst
    FROM "UserAchievement" ua
    JOIN "Achievement" a ON a.id = ua."achievementId"
    WHERE ua."unlockedAt" >= ${startsAt} AND ua."unlockedAt" < ${endsAt}`;
}

/** Points de saison : seuls comptent les jeux déjà commencés avant son ouverture. */
export async function seasonStats(season: Season) {
  const { startsAt, endsAt, completionBonus } = season;
  const ranking = await db.$queryRaw<
    {
      id: string;
      handle: string;
      displayName: string;
      avatarUrl: string | null;
      avatarMotionUrl: string | null;
      frame: string | null;
      frameMotionUrl: string | null;
      isPublic: boolean;
      points: bigint;
      ignored: bigint;
      unlocked: bigint;
    }[]
  >`
    WITH unlocks AS (${seasonUnlocks(season)}), started AS (
      SELECT DISTINCT ua."userId", a."gameId"
      FROM "UserAchievement" ua
      JOIN "Achievement" a ON a.id = ua."achievementId"
      WHERE ua."unlockedAt" < ${startsAt}
    ), earned AS (
      SELECT u."userId",
             coalesce(sum(CASE
               WHEN u."globalRarity" IS NULL THEN ${RARITY_POINTS.uncommon}::int
               WHEN u."globalRarity" > 50 THEN ${RARITY_POINTS.common}::int
               WHEN u."globalRarity" >= 20 THEN ${RARITY_POINTS.uncommon}::int
               WHEN u."globalRarity" >= 5 THEN ${RARITY_POINTS.rare}::int
               ELSE ${RARITY_POINTS.epic}::int
             END) FILTER (WHERE NOT u.burst), 0) AS points,
             count(*) FILTER (WHERE u.burst) AS ignored
      FROM unlocks u
      JOIN started s ON s."userId" = u."userId" AND s."gameId" = u."gameId"
      GROUP BY 1
    ), finished AS (
      SELECT ug."userId", count(*) * ${completionBonus}::int AS points
      FROM "UserGame" ug
      JOIN started s ON s."userId" = ug."userId" AND s."gameId" = ug."gameId"
      WHERE ug.completion >= 100
        AND ug."lastUnlockedAt" >= ${startsAt} AND ug."lastUnlockedAt" < ${endsAt}
        AND NOT EXISTS (
          SELECT 1 FROM unlocks b
          WHERE b."userId" = ug."userId" AND b."gameId" = ug."gameId" AND b.burst
        )
      GROUP BY 1
    ), total AS (
      SELECT count(*) AS unlocked
      FROM unlocks ua
      JOIN "User" u ON u.id = ua."userId" AND u."isPublic"
      WHERE NOT ua.burst
    )
    SELECT u.id, u.handle, u."displayName", u."avatarUrl", u."avatarMotionUrl", u.frame,
           u."frameMotionUrl", u."isPublic",
           (coalesce(e.points, 0) + coalesce(f.points, 0))::bigint AS points,
           coalesce(e.ignored, 0)::bigint AS ignored,
           t.unlocked
    FROM earned e
    FULL JOIN finished f USING ("userId")
    JOIN "User" u ON u.id = "userId" AND ${rankedUser('u')}
    CROSS JOIN total t
    ORDER BY points DESC, u.handle`;

  // Sans aucune ligne, personne n'a rien débloqué pendant la saison.
  return {
    unlocked: Number(ranking[0]?.unlocked ?? 0),
    ranking: ranking.map(({ unlocked: _unlocked, ...row }) => ({
      ...row,
      points: Number(row.points),
      ignored: Number(row.ignored),
    })),
  };
}

export type SeasonStats = Awaited<ReturnType<typeof seasonStats>>;
