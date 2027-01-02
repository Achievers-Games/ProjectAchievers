import { EDITIONS } from '#lib/boosters';
import type { CollectionSlot } from '#lib/card-collection';
import type { EditionKind } from '#prisma';
import { cardFrames } from './booster-art';
import { familyArt } from './boosters';
import { bannerProgress } from './card-banner';
import { db } from './db';
import { familyCovers } from './game-covers';
import { OFFICIAL_GUIDE } from './queries/game-page';

/** Les collectionneurs du site, pour donner la rareté réelle d'une carte. Recompté par minute. */
let collectorCache: { at: number; count: Promise<number> } | null = null;
function collectorCount() {
  if (!collectorCache || Date.now() - collectorCache.at > 60_000) {
    const count = db.user.count({ where: { boostersOpened: { gt: 0 } } });
    collectorCache = { at: Date.now(), count };
    // Une lecture ratée ne reste pas en mémoire une minute.
    count.catch(() => (collectorCache = null));
  }
  return collectorCache.count;
}

/**
 * Toute la collection d'un joueur : une place par illustration, possédée ou non. Comptent les
 * éditions qui sortent des boosters, et celles qu'il possède encore après leur retrait.
 */
export async function collectionSlots(userId: string): Promise<CollectionSlot[]> {
  const rows = await db.$queryRaw<
    {
      editionId: string;
      familyKey: string;
      variant: string;
      kind: EditionKind;
      artwork: string | null;
      assetPath: string;
      ownerCount: number;
      enabled: boolean;
      obtainedAt: Date | null;
    }[]
  >`
    SELECT e.id AS "editionId", e."familyKey", e.variant, e.kind, e.artwork, e."assetPath",
      e."ownerCount", f.enabled, ue."obtainedAt"
    FROM "GameEdition" e
    JOIN "CardFamily" f ON f."familyKey" = e."familyKey"
    LEFT JOIN "UserEdition" ue ON ue."editionId" = e.id AND ue."userId" = ${userId}
    WHERE EXISTS (SELECT 1 FROM "Game" g WHERE g."familyKey" = e."familyKey")
      AND (ue."editionId" IS NOT NULL OR (f.enabled AND NOT e.retired
        AND NOT EXISTS (SELECT 1 FROM "Game" g WHERE g."familyKey" = e."familyKey" AND g."adultOnly")))
    ORDER BY e."familyKey", e.variant`;
  const families = [...new Set(rows.map((row) => row.familyKey))];
  const [art, frames, banners, covers, collectors, guides, steam] = await Promise.all([
    familyArt(families),
    cardFrames(userId, families),
    bannerProgress(userId, families),
    familyCovers(userId, families),
    collectorCount(),
    db.guide.findMany({
      where: { ...OFFICIAL_GUIDE, game: { familyKey: { in: families } } },
      orderBy: [{ score: 'desc' }, { id: 'asc' }],
      select: { id: true, game: { select: { slug: true, familyKey: true } } },
    }),
    db.game.findMany({
      where: { familyKey: { in: families }, platform: 'STEAM' },
      orderBy: { createdAt: 'asc' },
      select: { familyKey: true, platformGameId: true },
    }),
  ]);
  const places = Map.groupBy(rows, (row) => `${row.familyKey}:${row.variant}`);
  return [...places].flatMap(([id, editions]) => {
    const { familyKey } = editions[0]!;
    const game = art.get(familyKey);
    const frame = frames.get(familyKey);
    if (!game || !frame) return [];
    const guide = guides.find((entry) => entry.game?.familyKey === familyKey);
    const app = steam.find((entry) => entry.familyKey === familyKey);
    return {
      id,
      familyKey,
      name: game.name,
      slug: frame.slug,
      platform: frame.platform,
      console: frame.console,
      totalAchievements: frame.totalAchievements,
      artwork: editions.find((edition) => edition.artwork)?.artwork ?? null,
      theme: frame.theme,
      kinds: EDITIONS.filter((kind) => editions.some((edition) => edition.kind === kind)),
      owned: editions.flatMap(({ editionId, kind, assetPath, obtainedAt, ownerCount }) =>
        obtainedAt
          ? {
              editionId,
              kind,
              assetPath,
              obtainedAt,
              ownerShare: collectors ? Math.min(1, ownerCount / collectors) : null,
            }
          : [],
      ),
      progress: frame.progress,
      bannerCompletion: editions[0]!.enabled ? (banners.get(familyKey) ?? null) : null,
      coverId: covers.get(familyKey)?.cover.editionId ?? null,
      guideHref: guide?.game ? `/jeux/${guide.game.slug}/guides/${guide.id}` : null,
      steamHref: app ? `https://store.steampowered.com/app/${app.platformGameId}/` : null,
    };
  });
}
