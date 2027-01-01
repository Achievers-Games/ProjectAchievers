import {
  DRAWABLE_GAMES,
  draftCardPaths,
  type CatalogueGame,
  type DraftGame,
} from '#lib/card-catalogue';
import { logger } from '#lib/logger';
import type { EditionKind } from '#prisma';
import { db } from './db';

const log = logger('Catalogue de cartes');

/**
 * Recopie le catalogue en base. Rejouable : chaque jeu crée ou met à jour sa famille et ses
 * éditions, un jeu retiré du catalogue est désactivé (ses cartes restent possédées). Un jeu que
 * personne n'a encore importé attend : sa famille n'existe pas tant que le jeu n'est pas en base.
 * Renvoie le nombre de jeux recopiés.
 */
export async function syncCardCatalogue(
  catalogue: readonly (CatalogueGame | DraftGame)[] = DRAWABLE_GAMES,
) {
  const games = await db.game.findMany({
    where: {
      platform: 'STEAM',
      platformGameId: { in: catalogue.map((entry) => entry.steamAppId) },
      familyKey: { not: null },
    },
    select: { platformGameId: true, familyKey: true },
  });
  const families = new Map(games.map((game) => [game.platformGameId, game.familyKey!]));
  const listed: string[] = [];
  for (const entry of catalogue) {
    const familyKey = families.get(entry.steamAppId);
    if (!familyKey) continue;
    listed.push(familyKey);
    const artwork = entry.artwork ?? null;
    const enabled = entry.enabled ?? false;
    const base = Object.entries(draftCardPaths(entry)).map(([kind, assetPath]) => ({
      kind: kind as EditionKind,
      assetPath,
    }));
    const others = (entry.illustrations ?? []).flatMap((illustration) =>
      Object.entries(draftCardPaths(illustration)).map(([kind, assetPath]) => ({
        kind: kind as EditionKind,
        variant: illustration.id,
        artwork: illustration.artwork,
        assetPath,
      })),
    );
    await db.$transaction([
      db.cardFamily.upsert({
        where: { familyKey },
        create: { familyKey, enabled },
        update: { enabled },
      }),
      ...base.map(({ kind, assetPath }) =>
        db.gameEdition.upsert({
          where: { familyKey_kind_variant: { familyKey, kind, variant: 'base' } },
          create: { familyKey, kind, artwork, assetPath },
          update: { artwork, assetPath },
        }),
      ),
      ...others.map(({ kind, variant, artwork, assetPath }) =>
        db.gameEdition.upsert({
          where: { familyKey_kind_variant: { familyKey, kind, variant } },
          create: { familyKey, kind, variant, artwork, assetPath },
          update: { artwork, assetPath, retired: false },
        }),
      ),
      // Une carte dont l'illustration ou la rareté n'est plus au catalogue sort des boosters ; les
      // éditions de base, jamais.
      db.gameEdition.updateMany({
        where: {
          familyKey,
          variant: { not: 'base' },
          retired: false,
          NOT: others.map(({ kind, variant }) => ({ kind, variant })),
        },
        data: { retired: true },
      }),
    ]);
  }
  const retired = await db.cardFamily.updateMany({
    where: { familyKey: { notIn: listed }, enabled: true },
    data: { enabled: false },
  });
  if (retired.count) log.info(`${retired.count} jeu(x) retiré(s) des boosters`);
  return listed.length;
}
