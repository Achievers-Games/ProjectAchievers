import { db } from '../db';
import { logger } from '#lib/logger';
import { availableProviders } from '../providers';
import { fetchOwnedApps, fetchUnlockList, fetchUnlocks, type OwnedGame } from './steam-http';
import { saveProgress } from './store';
import { SyncError } from './errors';

const log = logger('Succès en direct');

/** Un joueur présent voit ses jeux bloqués relus au plus toutes les 30 s. */
const BLOCKED_EVERY = 30_000;
const blockedReads = new Map<string, number>();
/** La dernière revue relue par la tournée de fond : la suivante reprend juste après. */
let blockedCursor: string | null = null;

/**
 * Relit les jeux bloqués ou en attente, sans attendre que le joueur y rejoue : une remise à zéro
 * (`reset_all_stats`) lève le blocage aussitôt, et le temps de jeu frais (hors ligne compris)
 * refait le score de confiance. `userIds` : les joueurs présents, ou celui qui ouvre la page de
 * son jeu bloqué ; sans eux, tous les comptes, pour la tournée de fond.
 */
export async function recheckBlockedSteam(userIds?: string[], limit = 50, gameId?: string) {
  if (!availableProviders().STEAM) return;
  const now = Date.now();
  const due = userIds?.filter((id) => now - (blockedReads.get(id) ?? 0) >= BLOCKED_EVERY);
  if (due && !due.length) return;
  // La tournée de fond avance d'une page à chaque passage ; sinon, les 50 plus anciens blocages
  // (souvent des refus définitifs) seraient relus à chaque fois, et jamais les suivants.
  const rotating = !due && !gameId;
  const page = (after: string | null) =>
    db.steamIntegrityReview.findMany({
      where: {
        userId: due ? { in: due } : { not: null },
        ...(gameId && { gameId }),
        ...(after && { id: { gt: after } }),
        OR: [
          { status: 'PENDING' },
          { suspendedAt: { not: null } },
          { rejected: { isEmpty: false } },
        ],
      },
      orderBy: { id: 'asc' },
      take: limit,
      select: {
        id: true,
        userId: true,
        steamId: true,
        gameId: true,
        game: { select: { platformGameId: true } },
      },
    });
  let reviews = await page(rotating ? blockedCursor : null);
  if (rotating && reviews.length < limit && blockedCursor) {
    // Bout de la liste : la tournée repart du début pour compléter la page.
    const seen = new Set(reviews.map((review) => review.id));
    const restart = (await page(null)).filter((review) => !seen.has(review.id));
    reviews = [...reviews, ...restart.slice(0, limit - reviews.length)];
  }
  if (rotating) blockedCursor = reviews.at(-1)?.id ?? null;
  for (const id of due ?? []) blockedReads.set(id, now);
  const byAccount = new Map<string, { userId: string; steamId: string; games: typeof reviews }>();
  for (const review of reviews) {
    const key = `${review.userId}:${review.steamId}`;
    const entry = byAccount.get(key) ?? {
      userId: review.userId!,
      steamId: review.steamId,
      games: [],
    };
    entry.games.push(review);
    byAccount.set(key, entry);
  }
  for (const { userId, steamId, games } of byAccount.values()) {
    const linked = await db.linkedAccount.findUnique({
      where: { provider_providerUserId: { provider: 'STEAM', providerUserId: steamId } },
      select: { userId: true },
    });
    // Le compte Steam a changé de main : la revue suit le compte, pas l'ancien joueur.
    if (linked?.userId !== userId) continue;
    const owned = await fetchOwnedApps(
      steamId,
      games.map((game) => Number(game.game.platformGameId)),
    ).catch(() => [] as OwnedGame[]);
    const sources = new Map(owned.map((game) => [String(game.appid), game]));
    for (const game of games) {
      const appId = game.game.platformGameId;
      try {
        const { unlocks, cleared } = await fetchUnlockList(steamId, Number(appId));
        const source = sources.get(appId);
        await saveProgress(
          userId,
          game.gameId,
          unlocks,
          {
            achievementsCheckedAt: new Date(),
            ...(source && {
              playtimeMinutes: source.playtime_forever ?? 0,
              offlinePlaytimeMinutes: source.playtime_disconnected ?? 0,
            }),
          },
          { steamId, complete: true, cleared },
        );
      } catch (cause) {
        if (!(cause instanceof SyncError)) log.error('Jeu bloqué :', cause);
      }
    }
  }
}

/** Revérifie quelques anciens lots à chaque passage, avec les heures fournies par Steam. */
export async function auditSteamHistory(limit = 24, userId?: string) {
  if (!availableProviders().STEAM) return;
  const games = await db.$queryRaw<
    { userId: string; steamId: string; gameId: string; appId: string }[]
  >`
    SELECT ug."userId", la."providerUserId" AS "steamId", ug."gameId", g."platformGameId" AS "appId"
    FROM "UserGame" ug JOIN "Game" g ON g.id = ug."gameId"
    JOIN "LinkedAccount" la ON la."userId" = ug."userId" AND la.provider = 'STEAM'
    WHERE (${userId ?? null}::text IS NULL OR ug."userId" = ${userId ?? null}) AND g.platform = 'STEAM'
      AND (EXISTS (
        -- Les revues ouvertes avant le score de confiance sont relues une fois pour le calculer.
        SELECT 1 FROM "SteamIntegrityReview" r
        WHERE r."gameId" = g.id AND r."userId" = ug."userId" AND r.status = 'PENDING'
          AND r."suspendedAt" IS NULL AND r.trust IS NULL
      ) OR (ug."reportedUnlockedCount" IS NULL
      AND NOT g."allowSteamBatches" AND g.name NOT ILIKE 'Zup!%'
      AND g."platformGameId" <> '1258080' AND ug."unlockedCount" >= 8
      AND EXISTS (
        SELECT 1 FROM "UserAchievement" ua JOIN "Achievement" a ON a.id = ua."achievementId"
        WHERE a."gameId" = g.id AND ua."userId" = ug."userId" AND ua."unlockedAt" > '2003-09-12'
        GROUP BY date_trunc('second', ua."unlockedAt")
        HAVING count(*) >= 20 OR count(*) >= greatest(10, ceil(g."totalAchievements" * 0.2))
          OR count(*) >= greatest(8, ceil(g."totalAchievements" * 0.65))
      ))
      -- Moins d'une minute de jeu par succès, sans lot : relu au plus une fois par semaine pour
      -- le contrôle du rythme (steamPaceSuspects), qui tranche avec la rareté et les pairs.
      -- Ou un 100 % obtenu en moins d'un dixième du temps complétionniste de Lure.
      OR (ug."unlockedCount" >= 10 AND ug."playtimeMinutes" > 0
        AND (ug."playtimeMinutes" < ug."unlockedCount" OR (
          g."totalAchievements" > 0 AND ug."unlockedCount" >= g."totalAchievements"
          AND EXISTS (
            SELECT 1
            FROM "LureGame" lg
            WHERE lg."steamAppId" = g."platformGameId" AND lg.found
              AND lg."completionistMinutes" >= 60
              AND ug."playtimeMinutes" < 0.1 * lg."completionistMinutes"
          )
        ))
        AND NOT la."playtimeHidden" AND NOT g."crossProgress"
        AND (ug."achievementsCheckedAt" IS NULL
          OR ug."achievementsCheckedAt" < now() - interval '7 days')
        AND NOT EXISTS (
          SELECT 1 FROM "SteamIntegrityReview" r
          WHERE r."gameId" = g.id AND r."userId" = ug."userId"
            AND (r.status = 'PENDING' OR r."suspendedAt" IS NOT NULL)
        )))
    ORDER BY ug."achievementsCheckedAt" ASC NULLS FIRST, ug."gameId"
    LIMIT ${limit}`;
  for (const game of games) {
    const { userId, steamId } = game;
    const checked = new Date();
    try {
      const unlocks = await fetchUnlocks(steamId, Number(game.appId));
      await saveProgress(
        userId,
        game.gameId,
        unlocks,
        { achievementsCheckedAt: checked },
        {
          steamId,
          complete: true,
        },
      );
    } catch (cause) {
      // Un jeu illisible (succès devenus privés) passe derrière les autres : sans cela, il resterait
      // le plus ancien et reprendrait la tête de la liste à chaque passage.
      await db.userGame.updateMany({
        where: { userId, gameId: game.gameId },
        data: { achievementsCheckedAt: checked },
      });
      if (!(cause instanceof SyncError)) log.error('Contrôle des anciens succès Steam :', cause);
    }
  }
}
