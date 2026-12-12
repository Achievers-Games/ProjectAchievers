import { logger } from '#lib/logger';
import { copiesFor, copyKey, type Reward } from '#lib/collection';
import { db } from '../db';
import { hasRecentFeat, isPublicGame, publicUser, RARE_CARD } from '../queries';
import { checkSiteAchievements } from '../site-achievements';
import { grantFramesThrottled } from '../frames';
import { publishCard, publishHighlight, publishUnlock } from './events';
import type { UnlockedGame } from './types';

const log = logger('Synchronisation');

export const MAX_REWARDS = 10;
/** Une rafale de succès ne doit pas noyer la page sous les annonces. */
export const MAX_POPS = 5;
/** Au-delà, la carte est ancienne : lier un compte ne doit pas inonder le fil en direct. */
const LIVE_CARD_MAX_AGE = 48 * 60 * 60 * 1000;

type CardReward = Reward & {
  game: Parameters<typeof isPublicGame>[0] & { tier: number | null; console?: string | null };
};

/** Un calcul de succès raté ne doit jamais faire échouer ce qui l'a déclenché. */
export const reviewSiteAchievements = (userId: string) =>
  checkSiteAchievements(userId).catch((cause) => log.error('Succès du site :', cause));

export async function rareCards(userId: string) {
  const rows = await db.userGame.findMany({
    where: { userId, hidden: false, ...RARE_CARD },
    select: {
      gameId: true,
      unlockedCount: true,
      completion: true,
      platinum: true,
      lastUnlockedAt: true,
      game: {
        select: {
          name: true,
          slug: true,
          platform: true,
          console: true,
          headerUrl: true,
          totalAchievements: true,
          adultOnly: true,
          contentCheckedAt: true,
          familyKey: true,
          tier: true,
        },
      },
    },
  });
  return new Map(
    rows.map(({ gameId, game, lastUnlockedAt, ...progress }): [string, CardReward] => [
      gameId,
      { game, progress, unlockedAt: lastUnlockedAt },
    ]),
  );
}

/** Les cartes annoncées il y a peu, par joueur et par jeu. */
const announced = new Map<string, number>();
const ANNOUNCED_FOR = 10 * 60_000;

/**
 * Deux synchronisations d'un même joueur peuvent alterner (elles rendent leur créneau tous les
 * vingt jeux) : la carte gagnée par l'une figure alors aussi dans le relevé final de l'autre.
 * Elle ne se révèle qu'une fois.
 */
function firstAnnouncement(userId: string, gameId: string, now = Date.now()) {
  if (announced.size > 5_000) {
    for (const [key, at] of announced) if (now - at > ANNOUNCED_FOR) announced.delete(key);
  }
  const key = `${userId}:${gameId}`;
  const last = announced.get(key);
  if (last !== undefined && now - last <= ANNOUNCED_FOR) return false;
  announced.set(key, now);
  return true;
}

function newRewards(
  userId: string,
  before: Map<string, CardReward>,
  after: Map<string, CardReward>,
) {
  return [...after].filter(([id]) => !before.has(id) && firstAnnouncement(userId, id));
}

export const syncUser = (userId: string) =>
  db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { ...publicUser, isPublic: true, showAdult: true },
  });

type SyncUser = Awaited<ReturnType<typeof syncUser>>;

export function announceUnlock(user: SyncUser, userId: string, game: UnlockedGame, count: number) {
  if (!user.isPublic || !isPublicGame(game)) return;
  void hasRecentFeat(userId, game.id, new Date(Date.now() - LIVE_CARD_MAX_AGE))
    .then((feat) => feat && publishHighlight())
    .catch((cause) => log.error('Fil global :', cause));
  publishUnlock({
    user: user.displayName,
    handle: user.handle,
    avatarUrl: user.avatarUrl,
    avatarMotionUrl: user.avatarMotionUrl,
    frame: user.frame,
    frameMotionUrl: user.frameMotionUrl,
    game: game.name,
    gameSlug: game.slug,
    count,
  });
}

/** Le niveau et les exemplaires d'une carte viennent de toute sa famille de jeux terminés. */
function dressCards(
  cards: [gameId: string, card: CardReward][],
  after: Map<string, CardReward>,
  showAdult: boolean,
  celebrate: Map<string, string>,
) {
  const families = Map.groupBy(after.values(), ({ game }) => game.familyKey ?? game.slug);
  return cards
    .map(([gameId, card]) => {
      const family = families.get(card.game.familyKey ?? card.game.slug) ?? [card];
      return {
        ...card,
        tier: Math.max(...family.map(({ game }) => game.tier ?? 1)),
        copies: copiesFor(new Set(family.map(({ game }) => copyKey(game))).size),
        celebrate: celebrate.get(gameId) ?? null,
      };
    })
    .filter(({ game }) => showAdult || !game.adultOnly);
}

/** Le dernier succès arrivé sur chacun de ces jeux : celui qui a fait tomber la carte. */
async function finishingUnlocks(userId: string, gameIds: string[]) {
  if (!gameIds.length) return new Map<string, string>();
  const rows = await db.$queryRaw<{ gameId: string; achievementId: string }[]>`
    SELECT DISTINCT ON (a."gameId") a."gameId", ua."achievementId"
    FROM "UserAchievement" ua
    JOIN "Achievement" a ON a.id = ua."achievementId"
    WHERE ua."userId" = ${userId} AND a."gameId" = ANY(${gameIds}::text[])
    ORDER BY a."gameId", ua."unlockedAt" DESC, ua."achievementId"`;
  return new Map(rows.map((row) => [row.gameId, row.achievementId]));
}

/** Au-delà, une carte manquée n'est plus une nouvelle : la collection la montre déjà. */
const PENDING_CARD_DAYS = 7;

/**
 * Les cartes que le joueur n'a pas encore vues : un jeu terminé pendant qu'aucune de ses pages
 * n'était ouverte (le suivi Steam lit aussi les joueurs absents) se révèle à son retour. Une
 * carte attend tant que le succès qui l'a fait tomber n'a été fêté sur aucune page.
 */
export async function pendingCards(userId: string) {
  const since = new Date(Date.now() - PENDING_CARD_DAYS * 24 * 60 * 60 * 1000);
  const rows = await db.$queryRaw<{ gameId: string; achievementId: string }[]>`
    SELECT ug."gameId", (
      SELECT ua."achievementId"
      FROM "UserAchievement" ua JOIN "Achievement" a ON a.id = ua."achievementId"
      WHERE ua."userId" = ug."userId" AND a."gameId" = ug."gameId"
        AND ua."unlockedAt" = ug."lastUnlockedAt"
      ORDER BY ua."achievementId" LIMIT 1
    ) AS "achievementId"
    FROM "UserGame" ug
    WHERE ug."userId" = ${userId} AND NOT ug.hidden AND ug.completion >= 100
      AND ug."lastUnlockedAt" >= ${since}
      AND NOT EXISTS (
        SELECT 1
        FROM "UserAchievement" ua JOIN "Achievement" a ON a.id = ua."achievementId"
        WHERE ua."userId" = ug."userId" AND a."gameId" = ug."gameId"
          AND ua."unlockedAt" = ug."lastUnlockedAt" AND ua."celebratedAt" IS NOT NULL
      )
    ORDER BY ug."lastUnlockedAt" DESC
    LIMIT ${MAX_REWARDS}`;
  const waiting = rows.filter((row) => row.achievementId);
  if (!waiting.length) return [];
  const [after, user] = await Promise.all([
    rareCards(userId),
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { showAdult: true } }),
  ]);
  const cards = waiting.flatMap(({ gameId }): [string, CardReward][] => {
    const card = after.get(gameId);
    return card ? [[gameId, card]] : [];
  });
  const celebrate = new Map(waiting.map((row) => [row.gameId, row.achievementId]));
  return dressCards(cards, after, user.showAdult, celebrate);
}

/** Annonce les cartes apparues depuis `before` et renvoie celles à révéler au joueur. */
export async function announceCards(
  user: SyncUser,
  userId: string,
  before: Map<string, CardReward>,
) {
  const after = await rareCards(userId);
  const fresh = newRewards(userId, before, after);
  const celebrate = await finishingUnlocks(
    userId,
    fresh.map(([gameId]) => gameId),
  );
  const rewards = dressCards(fresh, after, user.showAdult, celebrate);
  if (user.isPublic) {
    const { displayName, handle, avatarUrl, avatarMotionUrl, frame, frameMotionUrl } = user;
    for (const { game, unlockedAt, copies, tier } of rewards) {
      const recent = unlockedAt && Date.now() - unlockedAt.getTime() < LIVE_CARD_MAX_AGE;
      if (unlockedAt && recent && isPublicGame(game)) {
        publishCard({
          user: { displayName, handle, avatarUrl, avatarMotionUrl, frame, frameMotionUrl },
          game: { ...game, tier },
          copies,
          unlockedAt,
        });
      }
    }
  }
  await grantFramesThrottled().catch((cause) => log.error('Cadres :', cause));
  return rewards;
}
