import { Prisma } from '#prisma';
import { logger } from '#lib/logger';
import { db } from './db';
import { profitableGames, suggestions } from './recommendations';
import { backgroundWork } from './workload';

const log = logger('Suggestions');

type Suggested = Awaited<ReturnType<typeof suggestions>>;
type Profitable = Awaited<ReturnType<typeof profitableGames>>;
export interface HomeRails {
  suggested: Suggested;
  profitable: Profitable;
}

/** Sans rien de neuf chez le joueur, les taux et les durées bougent assez peu pour un jour. */
const MAX_AGE = 24 * 60 * 60 * 1000;

const running = new Map<string, Promise<HomeRails>>();

/** Calcule et range les rangées d'un joueur ; deux demandes simultanées partagent le calcul. */
function prepare(userId: string, showAdult: boolean) {
  const key = `${userId}:${showAdult}`;
  const known = running.get(key);
  if (known) return known;
  const task = (async () => {
    // Daté du début : une synchronisation pendant le calcul le laisse périmé.
    const computedAt = new Date();
    const suggested = await suggestions(userId, showAdult);
    const profitable = await profitableGames(userId, showAdult);
    const data = {
      suggested: (suggested ?? Prisma.JsonNull) as unknown as Prisma.InputJsonValue,
      profitable: profitable as unknown as Prisma.InputJsonValue,
      computedAt,
    };
    await db.homeRails.upsert({
      where: { userId_showAdult: { userId, showAdult } },
      create: { userId, showAdult, ...data },
      update: data,
    });
    return { suggested, profitable };
  })().finally(() => running.delete(key));
  running.set(key, task);
  return task;
}

/** Le joueur a du neuf : ses rangées seront refaites, à la fin de la synchro ou à sa visite. */
export async function staleHomeRails(userId: string) {
  await db.homeRails.updateMany({ where: { userId }, data: { staleAt: new Date() } });
}

const outdated = (row: { computedAt: Date; staleAt: Date | null }) =>
  Boolean(row.staleAt && row.staleAt >= row.computedAt) ||
  Date.now() - row.computedAt.getTime() > MAX_AGE;

/** Après une synchronisation : refait d'avance les rangées qu'elle a périmées. */
export async function refreshHomeRails(userId: string) {
  const rows = await db.homeRails.findMany({
    where: { userId },
    select: { showAdult: true, computedAt: true, staleAt: true },
  });
  for (const row of rows) if (outdated(row)) await prepare(userId, row.showAdult);
}

/**
 * Ne garde que les jeux encore proposables, avec leur progression du moment : un jeu fini, caché,
 * écarté, bloqué ou délié depuis le calcul disparaît tout de suite, sans attendre le suivant.
 */
async function current(userId: string, showAdult: boolean, rails: HomeRails): Promise<HomeRails> {
  const { suggested, profitable } = rails;
  const listed = [...(suggested?.finish ?? []), ...(suggested?.start ?? []), ...profitable];
  if (!listed.length) return rails;
  const ids = [...new Set(listed.map((item) => item.game.id))];
  const rows = await db.$queryRaw<{ id: string; unlockedCount: number; completion: number }[]>`
    SELECT ug."gameId" AS id, ug."unlockedCount", ug.completion
    FROM "UserGame" ug JOIN "Game" g ON g.id = ug."gameId"
    WHERE ug."userId" = ${userId} AND ug."gameId" = ANY(${ids}::text[])
      AND NOT ug.hidden AND ug.completion < 100 AND (${showAdult} OR NOT g."adultOnly")
      AND NOT EXISTS (
        SELECT 1 FROM "DismissedSuggestion" d
        WHERE d."userId" = ug."userId" AND d."gameId" = ug."gameId"
      )
      AND NOT EXISTS (
        SELECT 1 FROM "SteamIntegrityReview" r
        WHERE r."userId" = ug."userId" AND r."gameId" = ug."gameId" AND r."suspendedAt" IS NOT NULL
      )`;
  const live = new Map(rows.map(({ id, ...progress }) => [id, progress]));
  const keep = <T extends { game: { id: string }; progress: object }>(items: T[]) =>
    items.flatMap((item) => {
      const progress = live.get(item.game.id);
      return progress ? [{ ...item, progress: { ...item.progress, ...progress } }] : [];
    });
  return {
    suggested: suggested && { finish: keep(suggested.finish), start: keep(suggested.start) },
    profitable: keep(profitable),
  };
}

/**
 * Les suggestions de l'accueil, lues toutes prêtes. Seule la toute première visite d'un joueur
 * attend leur calcul ; des rangées périmées sont servies pendant qu'elles se refont.
 */
export async function homeRails(userId: string, showAdult = false): Promise<HomeRails> {
  const row = await db.homeRails.findUnique({
    where: { userId_showAdult: { userId, showAdult } },
  });
  if (!row) return prepare(userId, showAdult);
  if (outdated(row)) {
    void backgroundWork('Suggestions', () => prepare(userId, showAdult)).catch((cause) =>
      log.error('Préparation :', cause),
    );
  }
  return current(userId, showAdult, {
    suggested: row.suggested as unknown as Suggested,
    profitable: row.profitable as unknown as Profitable,
  });
}
