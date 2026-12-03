import { describe, expect, it } from 'vitest';
import type { Provider } from '#prisma';
import { db } from './db';
import { unlinkAccount } from './account-links';
import { PREFIX, setupIntegration } from './test-helpers';

setupIntegration();

async function player(providers: Provider[]) {
  return db.user.create({
    data: {
      handle: `${PREFIX}-${Math.random()}`,
      displayName: PREFIX,
      accounts: {
        create: providers.map((provider) => ({
          provider,
          providerUserId: `${PREFIX}-${Math.random()}`,
          displayName: PREFIX,
        })),
      },
    },
    include: { accounts: true },
  });
}

describe('retrait des comptes liés', () => {
  it('conserve un moyen de connexion, même avec deux retraits simultanés', async () => {
    const user = await player(['DISCORD', 'GOOGLE']);
    const results = await Promise.all([
      unlinkAccount(user.id, 'DISCORD'),
      unlinkAccount(user.id, 'GOOGLE'),
    ]);
    expect(results).toContain(null);
    expect(results).toContain('last_login');
    expect(await db.linkedAccount.count({ where: { userId: user.id } })).toBe(1);
    expect(await unlinkAccount(user.id, 'PSN')).toBe('not_linked');
  });

  it('ne compte pas PSN comme moyen de connexion et attend une synchronisation en cours', async () => {
    const user = await player(['STEAM', 'PSN']);
    expect(await unlinkAccount(user.id, 'STEAM')).toBe('last_login');
    await db.linkedAccount.update({
      where: { userId_provider: { userId: user.id, provider: 'PSN' } },
      data: { syncStatus: 'SYNCING' },
    });
    expect(await unlinkAccount(user.id, 'PSN')).toBe('busy');
    expect(await db.linkedAccount.count({ where: { userId: user.id } })).toBe(2);
  });

  it('retire uniquement les données de la plateforme et détache la revue Steam sans la perdre', async () => {
    const user = await player(['STEAM', 'DISCORD']);
    const other = await player(['STEAM']);
    const steam = user.accounts.find((account) => account.provider === 'STEAM')!;
    const game = await db.game.create({
      data: {
        platform: 'STEAM',
        platformGameId: `${PREFIX}-${Math.random()}`,
        slug: `${PREFIX}-${Math.random()}`,
        name: PREFIX,
        achievements: { create: { platformAchievementId: 'a', name: 'A' } },
      },
      include: { achievements: true },
    });
    const psn = await db.game.create({
      data: {
        platform: 'PSN',
        platformGameId: `${PREFIX}-${Math.random()}`,
        slug: `${PREFIX}-${Math.random()}`,
        name: PREFIX,
      },
    });
    await db.userGame.createMany({
      data: [
        { userId: user.id, gameId: game.id },
        { userId: other.id, gameId: game.id },
        { userId: user.id, gameId: psn.id },
      ],
    });
    await db.userAchievement.createMany({
      data: [user, other].map(({ id: userId }) => ({
        userId,
        achievementId: game.achievements[0]!.id,
        unlockedAt: new Date(),
      })),
    });
    await db.pinnedGame.create({ data: { userId: user.id, gameId: game.id, position: 0 } });
    const review = await db.steamIntegrityReview.create({
      data: {
        userId: user.id,
        steamId: steam.providerUserId,
        gameId: game.id,
        flagged: ['a'],
        approved: [],
        rejected: [],
        snapshot: {},
      },
    });
    await db.linkedAccount.update({
      where: { id: steam.id },
      data: { frameUrl: 'https://frame.test' },
    });
    await db.user.update({
      where: { id: user.id },
      data: { frame: 'https://frame.test', frameMotionUrl: 'https://motion.test' },
    });
    expect(await unlinkAccount(user.id, 'STEAM')).toBeNull();
    expect(await db.userGame.count({ where: { userId: user.id, gameId: game.id } })).toBe(0);
    expect(await db.pinnedGame.count({ where: { userId: user.id } })).toBe(0);
    expect(await db.userAchievement.count({ where: { userId: user.id } })).toBe(0);
    expect(await db.userGame.count({ where: { userId: user.id, gameId: psn.id } })).toBe(1);
    expect(await db.userAchievement.count({ where: { userId: other.id } })).toBe(1);
    expect(
      await db.steamIntegrityReview.findUniqueOrThrow({ where: { id: review.id } }),
    ).toMatchObject({ userId: null, flagged: ['a'] });
    expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({
      frame: null,
      frameMotionUrl: null,
    });
  });

  it('conserve un cadre permanent lors du retrait d’un fournisseur de connexion', async () => {
    const user = await player(['EPIC', 'BLIZZARD']);
    await db.user.update({ where: { id: user.id }, data: { frame: 'scorpion' } });
    expect(await unlinkAccount(user.id, 'EPIC')).toBeNull();
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).frame).toBe('scorpion');
  });
});
