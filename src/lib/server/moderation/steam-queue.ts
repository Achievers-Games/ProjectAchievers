import { logger } from '#lib/logger';
import { db } from '../db';
import {
  corroboratedGames,
  heldSteamUnlocks,
  steamAchievementId,
  steamReviewUnlocks,
  steamUnlockKey,
  type SteamTrust,
} from '../steam-integrity';
import { recheckBlockedSteam } from '../sync/steam-audit';

const log = logger('Modération');
const STEAM_PAGE_SIZE = 50;

/** La file des dossiers Steam demandée, sa page, et le détail des dossiers de cette page. */
export async function steamQueue(params: URLSearchParams) {
  // Les dossiers validés, en tout ou partie, par un modérateur : les validations d'office n'ont
  // rien demandé à personne.
  const validated = {
    reviewedBy: { not: null },
    OR: [{ status: 'APPROVED' as const }, { status: 'REJECTED' as const, suspendedAt: null }],
  };
  const requestedQueue = params.get('steamQueue');
  const requestedReview = params.get('steamReview');
  const [queueRows, approved] = await Promise.all([
    db.steamIntegrityReview.findMany({
      where: { OR: [{ status: 'PENDING' }, { status: 'REJECTED', suspendedAt: { not: null } }] },
      select: {
        id: true,
        gameId: true,
        steamId: true,
        status: true,
        suspendedAt: true,
        openedAt: true,
        proofAt: true,
        flagged: true,
        reviewOnly: true,
        game: {
          select: {
            name: true,
            platformGameId: true,
            totalAchievements: true,
            allowSteamBatches: true,
            crossProgress: true,
          },
        },
      },
    }),
    db.steamIntegrityReview.findMany({
      where: validated,
      // La dernière décision d'abord : c'est celle qu'on revient vérifier.
      orderBy: [{ reviewedAt: 'desc' }, { id: 'asc' }],
      select: { id: true },
    }),
  ]);
  const pending = queueRows.filter((review) => review.status === 'PENDING');
  const byPlayer = Map.groupBy(
    pending.map((review) => ({ ...review, flagged: heldSteamUnlocks(review) })),
    (review) => review.steamId,
  );
  const related = new Map(
    pending.map((review) => [
      review.id,
      corroboratedGames(byPlayer.get(review.steamId) ?? [], review.gameId).filter(
        (gameId) => gameId !== review.gameId,
      ).length,
    ]),
  );
  const queues = {
    pending,
    proof: pending.filter((review) => review.proofAt),
    automatic: pending.filter((review) => review.suspendedAt),
    blocked: queueRows.filter((review) => review.status === 'REJECTED'),
  };
  const focus = requestedReview ? queueRows.find((review) => review.id === requestedReview) : null;
  const focusApproved =
    requestedReview && !focus ? approved.find((review) => review.id === requestedReview) : null;
  const steamQueue: keyof typeof queues | 'approved' =
    requestedQueue === 'proof' ||
    requestedQueue === 'automatic' ||
    requestedQueue === 'blocked' ||
    requestedQueue === 'approved'
      ? requestedQueue
      : focus?.status === 'REJECTED'
        ? 'blocked'
        : focusApproved
          ? 'approved'
          : 'pending';
  const focused = focus ?? focusApproved ?? null;
  const selected: { id: string }[] =
    steamQueue === 'approved'
      ? approved
      : queues[steamQueue].toSorted(
          (a, b) =>
            Number(Boolean(b.proofAt)) - Number(Boolean(a.proofAt)) ||
            Number(Boolean(b.suspendedAt)) - Number(Boolean(a.suspendedAt)) ||
            (related.get(b.id) ?? 0) - (related.get(a.id) ?? 0) ||
            a.openedAt.getTime() - b.openedAt.getTime() ||
            a.id.localeCompare(b.id),
        );
  const steamPageCount = Math.max(1, Math.ceil(selected.length / STEAM_PAGE_SIZE));
  const focusIndex = focused ? selected.findIndex((review) => review.id === focused.id) : -1;
  const requestedPage = Number(params.get('steamPage'));
  const steamPage =
    focusIndex >= 0
      ? Math.floor(focusIndex / STEAM_PAGE_SIZE) + 1
      : Number.isSafeInteger(requestedPage)
        ? Math.max(1, Math.min(steamPageCount, requestedPage))
        : 1;
  const offset = (steamPage - 1) * STEAM_PAGE_SIZE;
  const pageIds = selected.slice(offset, offset + STEAM_PAGE_SIZE).map((review) => review.id);
  const positionById = new Map(pageIds.map((id, index) => [id, index]));
  const reviews = await db.steamIntegrityReview.findMany({
    where: { id: { in: pageIds } },
    include: {
      game: {
        select: {
          id: true,
          name: true,
          slug: true,
          platformGameId: true,
          allowSteamBatches: true,
          crossProgress: true,
          totalAchievements: true,
        },
      },
      user: { select: { handle: true, displayName: true } },
      proofs: {
        orderBy: { createdAt: 'desc' },
        select: { id: true, message: true, createdAt: true, imageType: true },
      },
      decisions: {
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: {
          id: true,
          decision: true,
          accepted: true,
          refused: true,
          createdAt: true,
          moderator: { select: { handle: true, displayName: true } },
        },
      },
    },
  });
  // Une relecture de Steam vide les succès signalés d'un dossier tranché : ceux qui ont été
  // acceptés disent encore de quoi il s'agissait.
  const keysOf = (review: (typeof reviews)[number]) =>
    review.status === 'PENDING' || review.suspendedAt
      ? review.flagged
      : [...new Set([...review.flagged, ...review.approved])];
  reviews.sort((a, b) => positionById.get(a.id)! - positionById.get(b.id)!);
  // Les noms des succès signalés, en une jointure : un filtre par jeu et par liste de succès
  // coûtait bien plus cher.
  const wanted = reviews.flatMap((review) =>
    [...new Set(keysOf(review).map(steamAchievementId))].map((id) => [review.gameId, id] as const),
  );
  const reviewAchievements = wanted.length
    ? await db.$queryRaw<{ gameId: string; platformAchievementId: string; name: string }[]>`
        SELECT a."gameId", a."platformAchievementId", a.name
        FROM unnest(
          ${wanted.map(([gameId]) => gameId)}::text[], ${wanted.map(([, id]) => id)}::text[]
        ) AS row(game, id)
        JOIN "Achievement" a ON a."gameId" = row.game AND a."platformAchievementId" = row.id`
    : [];
  const names = new Map(
    reviewAchievements.map((achievement) => [
      `${achievement.gameId}:${achievement.platformAchievementId}`,
      achievement.name,
    ]),
  );

  return {
    steamQueue,
    steamPage,
    steamPageCount,
    steamFocus: focusIndex >= 0 && focused ? focused.id : null,
    steamCounts: {
      pending: queues.pending.length,
      proof: queues.proof.length,
      automatic: queues.automatic.length,
      blocked: queues.blocked.length,
      approved: approved.length,
    },
    steamReviews: reviews.map((review) => {
      const available = new Set(steamReviewUnlocks(review).map(steamUnlockKey));
      const keys = keysOf(review);
      const settled = keys !== review.flagged;
      const held = new Set(settled ? keys : heldSteamUnlocks(review));
      return {
        id: review.id,
        game: review.game,
        player: review.user,
        openedAt: review.openedAt,
        proofAt: review.proofAt,
        status: review.status,
        suspended: Boolean(review.suspendedAt),
        relatedGames: related.get(review.id) ?? 0,
        heldCount: keys.filter((key) => held.has(key) && available.has(key)).length,
        decisions: review.decisions,
        trust: review.trust as SteamTrust | null,
        proofs: review.proofs.map(({ imageType, ...proof }) => ({
          ...proof,
          image: imageType ? `/moderation/preuves/${proof.id}` : null,
        })),
        unlocks: keys
          .map((key) => {
            const achievementId = steamAchievementId(key);
            return {
              key,
              at: new Date(Number(key.slice(0, key.indexOf(':')))),
              name: names.get(`${review.gameId}:${achievementId}`) ?? achievementId,
              available: available.has(key),
              held: held.has(key),
            };
          })
          .sort((a, b) => a.at.getTime() - b.at.getTime()),
      };
    }),
  };
}

/**
 * Les jeux dont les lots groupés se répètent chez au moins trois joueurs, dont un validé par un
 * modérateur. `EXCEPT` écarte les succès revus sans être retenus : comparer chaque succès à cette
 * liste, qui en compte parfois des centaines, prenait un tiers de seconde.
 */
export const importSuggestions = () =>
  db.$queryRaw<
    {
      id: string;
      name: string;
      slug: string;
      players: number;
      approved: number;
      rejected: number;
    }[]
  >`
    SELECT g.id, g.name, g.slug, count(DISTINCT r."steamId")::int AS players,
      (count(*) FILTER (WHERE r.status = 'APPROVED' AND r."reviewedBy" IS NOT NULL))::int AS approved,
      (count(*) FILTER (WHERE r.status = 'REJECTED'))::int AS rejected
    FROM "SteamIntegrityReview" r JOIN "Game" g ON g.id = r."gameId"
    WHERE NOT g."crossProgress" AND NOT g."allowSteamBatches" AND cardinality(r.flagged) >= 8
      AND EXISTS (
        SELECT 1 FROM (
          SELECT unnest(r.flagged) AS unlock_key EXCEPT SELECT unnest(r."reviewOnly")
        ) held
        GROUP BY split_part(unlock_key, ':', 1)
        HAVING count(*) >= 8
      )
    GROUP BY g.id
    HAVING count(DISTINCT r."steamId") >= 3
      AND count(*) FILTER (WHERE r.status = 'APPROVED' AND r."reviewedBy" IS NOT NULL) > 0
    ORDER BY players DESC, g.name LIMIT 20`;

/** Les jeux Steam qui reprennent la progression d'une autre plateforme. */
export const crossProgressGames = () =>
  db.game.findMany({
    where: { crossProgress: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, slug: true },
  });

/** Marque un jeu comme reprenant une progression d'une autre plateforme, ou l'en retire. */
export async function setCrossProgress(gameId: string, marked: boolean) {
  await db.game.updateMany({
    where: { id: gameId, platform: 'STEAM' },
    data: { crossProgress: marked },
  });
  // Les joueurs suspendus d'office sur ce jeu sont relus tout de suite, sans attendre la tournée.
  if (marked) {
    void recheckBlockedSteam(undefined, 200, gameId).catch((cause: unknown) =>
      log.error('Relecture après progression partagée :', cause),
    );
  }
}
