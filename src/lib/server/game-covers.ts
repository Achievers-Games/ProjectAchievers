import { EDITIONS } from '#lib/boosters';
import type { EditionCover } from '#lib/game-box';
import { db } from './db';

/** L'image montrée pour un jeu, et toutes celles que le joueur peut lui donner. */
export interface FamilyCovers {
  cover: EditionCover;
  choices: EditionCover[];
}

/**
 * Les images sorties des boosters pour ces familles de jeux. L'image choisie par le joueur passe
 * d'abord ; sans choix, la plus rare, puis la plus récente. Un jeu sorti des boosters garde les
 * siennes : elles restent dans les collections.
 */
export async function familyCovers(userId: string, familyKeys: string[]) {
  const covers = new Map<string, FamilyCovers>();
  if (!familyKeys.length) return covers;
  const rows = await db.userEdition.findMany({
    where: { userId, edition: { familyKey: { in: familyKeys } } },
    orderBy: [{ obtainedAt: 'desc' }, { editionId: 'asc' }],
    select: {
      equipped: true,
      edition: {
        select: { id: true, familyKey: true, kind: true, assetPath: true, artwork: true },
      },
    },
  });
  for (const [familyKey, owned] of Map.groupBy(rows, (row) => row.edition.familyKey)) {
    const ranked = owned.toSorted(
      (a, b) => EDITIONS.indexOf(b.edition.kind) - EDITIONS.indexOf(a.edition.kind),
    );
    const toCover = ({ edition }: (typeof ranked)[number]): EditionCover => ({
      editionId: edition.id,
      kind: edition.kind,
      assetPath: edition.assetPath,
      artwork: edition.artwork,
    });
    covers.set(familyKey, {
      cover: toCover(ranked.find((row) => row.equipped) ?? ranked[0]!),
      choices: ranked.map(toCover),
    });
  }
  return covers;
}

/** Montre cette image sur la boîte et la carte du jeu. Faux si le joueur ne l'a pas. */
export async function chooseCover(userId: string, editionId: string) {
  const owned = await db.userEdition.findFirst({
    where: { userId, editionId },
    select: { edition: { select: { familyKey: true } } },
  });
  if (!owned) return false;
  await db.$transaction([
    db.userEdition.updateMany({
      where: {
        userId,
        equipped: true,
        editionId: { not: editionId },
        edition: { familyKey: owned.edition.familyKey },
      },
      data: { equipped: false },
    }),
    db.userEdition.update({
      where: { userId_editionId: { userId, editionId } },
      data: { equipped: true },
    }),
  ]);
  return true;
}
