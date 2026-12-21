import { Prisma } from '#prisma';
import { db } from '../db';
import { PLAYER_TTL, playerCache } from '../public-cache';
import {
  breakdownColumns,
  playerScores,
  scoreBreakdown,
  tierCounts,
  visibleGames,
  type BreakdownRow,
  type TierCounts,
} from './shared';

const BARELY_PLAYED_MINUTES = 60;

/** Un jeu lancé à peine une heure et jamais terminé, tiré au hasard. */
export async function barelyPlayedGame(userId: string, showAdult = false) {
  const games = await db.userGame.findMany({
    where: {
      userId,
      hidden: false,
      completion: { lt: 100 },
      playtimeMinutes: { gt: 0, lt: BARELY_PLAYED_MINUTES },
      // Un jeu sans succès n'a rien à terminer.
      game: { ...visibleGames(showAdult), headerUrl: { not: null }, totalAchievements: { gt: 0 } },
    },
    select: {
      playtimeMinutes: true,
      game: { select: { name: true, slug: true, headerUrl: true } },
    },
    take: 20,
  });
  const picked = games[Math.floor(Math.random() * games.length)];
  if (!picked?.game.headerUrl) return null;
  const { name, slug, headerUrl } = picked.game;
  return { name, slug, headerUrl, minutes: picked.playtimeMinutes };
}

/** Les chiffres d'un joueur, gardés entre deux de ses pages (voir `playerCache`). */
export const userStats = (userId: string) =>
  playerCache.read(`${userId}:stats`, () => readUserStats(userId), PLAYER_TTL);

async function readUserStats(userId: string) {
  const [collection, unlocked, played, earned] = await Promise.all([
    db.$queryRaw<(TierCounts & { games: bigint })[]>`
      SELECT count(*) AS games,
             count(*) FILTER (WHERE tier = 1) AS t1,
             count(*) FILTER (WHERE tier = 2) AS t2,
             count(*) FILTER (WHERE tier = 3) AS t3,
             count(*) FILTER (WHERE tier = 4) AS t4,
             count(*) FILTER (WHERE tier = 5) AS t5,
             count(*) FILTER (WHERE tier = 6) AS t6
      FROM (
        SELECT max(COALESCE(g.tier, 1)) FILTER (WHERE ug.completion >= 100) AS tier
        FROM "UserGame" ug
        JOIN "Game" g ON g.id = ug."gameId"
        WHERE ug."userId" = ${userId} AND NOT ug.hidden
        GROUP BY COALESCE(g."familyKey", g.id)
      ) families`,
    db.userAchievement.count({ where: { userId } }),
    // Toutes plateformes confondues ; un jeu caché par le joueur ne compte pas.
    db.$queryRaw<{ platform: string; minutes: bigint; ps4: bigint; ps5: bigint }[]>`
      SELECT g.platform::text AS platform, sum(ug."playtimeMinutes") AS minutes,
             sum(ug."ps4PlaytimeMinutes") AS ps4, sum(ug."ps5PlaytimeMinutes") AS ps5
      FROM "UserGame" ug JOIN "Game" g ON g.id = ug."gameId"
      WHERE ug."userId" = ${userId} AND NOT ug.hidden AND ug."playtimeMinutes" > 0
      GROUP BY g.platform ORDER BY g.platform
    `,
    db.$queryRaw<({ score: bigint } & BreakdownRow)[]>`
      WITH ${playerScores((id) => Prisma.sql`${id} = ${userId}`)}
      SELECT score, ${breakdownColumns('scores')} FROM scores`,
  ]);
  const tiers = tierCounts(collection[0]);
  return {
    games: Number(collection[0]?.games ?? 0),
    tiers,
    unlocked,
    // Même score qu'au classement : les succès selon leur rareté, et le bonus des paliers.
    points: Number(earned[0]?.score ?? 0),
    breakdown: scoreBreakdown(earned[0]),
    playtimeMinutes: played.reduce((total, row) => total + Number(row.minutes), 0),
    playtimeByPlatform: played.flatMap(({ platform, minutes, ps4, ps5 }) =>
      platform === 'PSN'
        ? [
            { platform: 'PS4', minutes: Number(ps4) },
            { platform: 'PS5', minutes: Number(ps5) },
            { platform: 'PSN', minutes: Number(minutes - ps4 - ps5) },
          ].filter((row) => row.minutes > 0)
        : [{ platform, minutes: Number(minutes) }],
    ),
  };
}

// Compatibilité des imports existants ; le calcul de saison a son propre domaine.
export { seasonStartedGames, seasonStats, type SeasonStats } from './season';
