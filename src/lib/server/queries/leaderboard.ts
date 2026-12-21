import { Prisma } from '#prisma';
import { db } from '../db';
import { HEAVY_MIN_AGE, HEAVY_TTL, publicCache } from '../public-cache';
import {
  breakdownColumns,
  playerScores,
  rankedUser,
  scoreBreakdown,
  tierCounts,
  type BreakdownRow,
  type TierCounts,
} from './shared';

export type LeaderboardPeriod = 'semaine' | 'mois' | 'tout';

const PERIOD_DAYS: Record<LeaderboardPeriod, number | null> = {
  semaine: 7,
  mois: 30,
  tout: null,
};

export async function leaderboard(period: LeaderboardPeriod, limit = 20, userIds?: string[]) {
  const days = PERIOD_DAYS[period];
  const since = days ? new Date(Date.now() - days * 86_400_000) : new Date(0);
  const rows = await db.$queryRaw<
    {
      handle: string;
      displayName: string;
      avatarUrl: string | null;
      avatarMotionUrl: string | null;
      frame: string | null;
      frameMotionUrl: string | null;
      unlocked: bigint;
    }[]
  >`
    SELECT u.handle, u."displayName", u."avatarUrl", u."avatarMotionUrl", u.frame, u."frameMotionUrl",
           count(*) AS unlocked
    FROM "UserAchievement" ua
    JOIN "User" u ON u.id = ua."userId" AND u."isPublic" AND ${rankedUser('u')}
    WHERE ua."unlockedAt" >= ${since}
      ${userIds ? Prisma.sql`AND u.id = ANY(${userIds}::text[])` : Prisma.empty}
    GROUP BY u.id
    ORDER BY unlocked DESC, u.handle
    LIMIT ${limit}`;
  return rows.map((row) => ({ ...row, unlocked: Number(row.unlocked) }));
}

/**
 * Classement principal : les succès selon leur rareté, et un bonus par palier de progression
 * dans chaque jeu (`playerScores`). Le classement de saison garde son propre calcul.
 */
async function rankedCollectors(limit: number) {
  const rows = await db.$queryRaw<
    ({
      id: string;
      handle: string;
      displayName: string;
      avatarUrl: string | null;
      avatarMotionUrl: string | null;
      frame: string | null;
      frameMotionUrl: string | null;
      score: bigint;
    } & TierCounts &
      BreakdownRow)[]
  >`
    WITH ranked AS (
      SELECT u.id FROM "User" u WHERE u."isPublic" AND ${rankedUser('u')}
    ), ${playerScores((userId) => Prisma.sql`${userId} IN (SELECT id FROM ranked)`)}
    SELECT u.id, u.handle, u."displayName", u."avatarUrl", u."avatarMotionUrl", u.frame,
           u."frameMotionUrl", s.t1, s.t2, s.t3, s.t4, s.t5, s.t6, s.score,
           ${breakdownColumns('s')}
    FROM scores s
    JOIN "User" u ON u.id = s."userId"
    -- Un joueur aux cartes sans succès lus reste classé : le cadre Collectionneur en dépend.
    WHERE s.score > 0 OR s.t1 + s.t2 + s.t3 + s.t4 + s.t5 + s.t6 > 0
    ORDER BY s.score DESC, u.handle
    LIMIT ${limit}`;

  return rows.map((row) => {
    const { id, handle, displayName, avatarUrl, avatarMotionUrl, frame, frameMotionUrl } = row;
    const tiers = tierCounts(row);
    return {
      id,
      handle,
      displayName,
      avatarUrl,
      avatarMotionUrl,
      frame,
      frameMotionUrl,
      tiers,
      cards: tiers.reduce((sum, count) => sum + count, 0),
      score: Number(row.score),
      breakdown: scoreBreakdown(row),
    };
  });
}

export async function collectors(limit = 100) {
  const rows = await rankedCollectors(limit);
  return rows.map(({ id: _id, ...row }) => row);
}

/** L'accueil partage uniquement le podium public ; les lectures métier restent fraîches. */
export const publicCollectors = (limit = 100) =>
  publicCache.read(`collectors:${limit}`, () => collectors(limit), HEAVY_TTL, HEAVY_MIN_AGE);
/** Les trois premiers du classement complet : un seul calcul en cache sert les deux pages. */
export const homePodium = async () => (await publicCollectors(100)).slice(0, 3);

/** Tout le classement, avec les identifiants : réservé à l'attribution des récompenses. */
export const allCollectors = () => rankedCollectors(Number.MAX_SAFE_INTEGER);

export type Collector = Awaited<ReturnType<typeof collectors>>[number];
