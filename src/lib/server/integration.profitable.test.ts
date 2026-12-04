import 'dotenv/config';
import { afterAll, describe, expect, it } from 'vitest';
import { db } from './db';
import { resolveIdentity } from './accounts';
import { profitableGames } from './recommendations';
import { PREFIX, identity, setupIntegration } from './test-helpers';

setupIntegration();
afterAll(() => db.lureGame.deleteMany({ where: { steamAppId: { startsWith: PREFIX } } }));

async function player() {
  const created = await resolveIdentity(identity(), null);
  if (!created.ok) throw new Error('compte non créé');
  return created.userId;
}

/**
 * Un jeu Steam (un taux par succès) et sa durée Lure pour le 100 %, dans la bibliothèque du
 * joueur avec les succès d'indices `unlocked` débloqués.
 */
async function owned(
  userId: string | null,
  label: string,
  rarities: (number | null)[],
  minutes: number,
  options: { tags?: number[]; unlocked?: number[] } = {},
) {
  const appId = `${PREFIX}-${Math.random()}`;
  await db.lureGame.create({
    data: { steamAppId: appId, found: true, completionistMinutes: minutes, fetchedAt: new Date() },
  });
  const game = await db.game.create({
    data: {
      platform: 'STEAM',
      platformGameId: appId,
      name: `${PREFIX} ${label}`,
      slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
      totalAchievements: rarities.length,
      tags: options.tags ?? [],
      achievements: {
        create: rarities.map((globalRarity, index) => ({
          platformAchievementId: String(index),
          name: `Succès ${index}`,
          globalRarity,
        })),
      },
    },
    include: { achievements: { orderBy: { platformAchievementId: 'asc' } } },
  });
  if (!userId) return game;
  const unlocked = options.unlocked ?? [];
  await db.userGame.create({
    data: {
      userId,
      gameId: game.id,
      unlockedCount: unlocked.length,
      totalCount: rarities.length,
      completion: (100 * unlocked.length) / rarities.length,
    },
  });
  await db.userAchievement.createMany({
    data: unlocked.map((index) => ({
      userId,
      achievementId: game.achievements[index]!.id,
      unlockedAt: new Date(),
    })),
  });
  return game;
}

describe('les jeux les plus rentables de la bibliothèque', () => {
  it('classe aux points qui restent par heure qui reste jusqu’au 100 %', async () => {
    const userId = await player();
    // Deux difficiles (25) doublés au 100 % : 100 points en 1 h.
    await owned(userId, 'court', [10, 10], 60);
    // Le même total en 4 h : moins rentable.
    await owned(userId, 'long', [10, 10], 240);
    // À moitié fait : 63 points (100 au 100 %, 37 déjà gagnés) pour la moitié de 2 h.
    await owned(userId, 'moitié', [10, 10], 120, { unlocked: [0] });
    // Le succès introuvable est déjà débloqué : le reste est à portée.
    await owned(userId, 'rare fait', [10, 0.5], 600, { unlocked: [1] });
    // Écartés : un succès hors de portée, un taux inconnu, un jeu en ligne, un jeu fini, un
    // jeu que le joueur n'a pas.
    await owned(userId, 'introuvable', [10, 0.5], 60);
    await owned(userId, 'sans taux', [10, null], 60);
    await owned(userId, 'en ligne', [10, 10], 60, { tags: [19, 3859] });
    await owned(userId, 'fini', [10, 10], 60, { unlocked: [0, 1] });
    await owned(null, 'pas à moi', [10, 10], 30);

    const rows = await profitableGames(userId);
    expect(rows.map((row) => row.game.name)).toEqual([
      `${PREFIX} court`,
      `${PREFIX} moitié`,
      `${PREFIX} long`,
      `${PREFIX} rare fait`,
    ]);
    expect(rows[0]).toMatchObject({ points: 100, hours: 1 });
    expect(rows[1]).toMatchObject({ points: 63, hours: 1, progress: { completion: 50 } });
  });
});
