import { withEditionStill } from '#lib/animated-card';
import type { CardFrameInfo } from '#lib/booster-reveal/reveal';
import { bannerProgress } from './card-banner';
import { cardClues, editionAssets, familyArt, type BoosterCard } from './boosters';
import { db } from './db';
import { frameThemes } from './frame-themes';

/**
 * De quoi dessiner chaque carte dans son cadre : la version du jeu où le joueur est le plus avancé,
 * ou à défaut la plus jouée, avec sa progression.
 */
export async function cardFrames(userId: string, familyKeys: string[]) {
  const frames = new Map<string, CardFrameInfo>();
  if (!familyKeys.length) return frames;
  const games = await db.game.findMany({
    where: { familyKey: { in: [...new Set(familyKeys)] } },
    orderBy: [{ players: { _count: 'desc' } }, { createdAt: 'asc' }],
    select: {
      id: true,
      familyKey: true,
      slug: true,
      platform: true,
      console: true,
      totalAchievements: true,
      tier: true,
      players: {
        where: { userId, hidden: false },
        select: { completion: true, unlockedCount: true, platinum: true },
      },
    },
  });
  const chosen = new Map<string, (typeof games)[number]>();
  const completion = (game: (typeof games)[number]) => game.players[0]?.completion ?? -1;
  for (const game of games) {
    if (!game.familyKey) continue;
    const best = chosen.get(game.familyKey);
    if (!best || completion(game) > completion(best)) chosen.set(game.familyKey, game);
  }
  const themes = await frameThemes([...chosen.values()].map((game) => game.id));
  for (const [familyKey, { id, players, tier, ...game }] of chosen)
    frames.set(familyKey, {
      theme: themes.get(id) ?? 'classic',
      slug: game.slug,
      platform: game.platform,
      console: game.console,
      totalAchievements: game.totalAchievements,
      tier: tier ?? 1,
      progress: players[0] ?? null,
    });
  return frames;
}

/**
 * Ajoute à chaque carte le nom et l'image de son jeu, le dossier de sa carte animée, son
 * cadre, et les indices qui font monter la tension avant de retourner une carte rare.
 */
export async function withArt(userId: string, cards: BoosterCard[]) {
  const rare = cards.filter((card) => card.kind !== 'RELIEF').map((card) => card.familyKey);
  const families = cards.map((card) => card.familyKey);
  const [art, assets, clues, progress, frames] = await Promise.all([
    familyArt(families),
    editionAssets(cards.map((card) => card.editionId)),
    cardClues(rare),
    bannerProgress(userId, families),
    cardFrames(userId, families),
  ]);
  return cards.map((card) => ({
    ...card,
    game: withEditionStill(art.get(card.familyKey), assets.get(card.editionId)?.assetPath),
    assetPath: assets.get(card.editionId)?.assetPath ?? null,
    artwork: assets.get(card.editionId)?.artwork ?? null,
    bannerCompletion: progress.get(card.familyKey) ?? null,
    frame: frames.get(card.familyKey) ?? null,
    clues: card.kind === 'RELIEF' ? null : (clues.get(card.familyKey) ?? null),
  }));
}
