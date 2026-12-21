import 'dotenv/config';
import { describe, expect, it } from 'vitest';
import { rarityClassOf } from '#lib/score';
import { resolveIdentity } from './accounts';
import { unlinkAccount } from './account-links';
import { db } from './db';
import { mergeUsers } from './merge';
import { nightlyScoreCheck, repairScoreCounts } from './score-counts';
import { saveAchievements, saveProgress, saveRarities, upsertGame } from './sync/store';
import { PREFIX, identity, setupIntegration } from './test-helpers';

setupIntegration();

const RATES = [80, 30, 10, 1, null];
const unlock = (index: number) => ({
  platformAchievementId: String(index),
  unlockedAt: new Date('2026-01-01'),
});

async function player(provider: 'STEAM' | 'PSN' | 'DISCORD' = 'PSN') {
  const created = await resolveIdentity(identity({ provider }), null);
  if (!created.ok) throw new Error('Joueur manquant');
  return created.userId;
}

async function game() {
  const platformGameId = `${PREFIX}-${Math.random()}`;
  const { id } = await upsertGame({ name: `${PREFIX} points`, platform: 'PSN', platformGameId });
  await saveAchievements(
    id,
    RATES.map((globalRarity, index) => ({
      platformAchievementId: String(index),
      name: `Succès ${index}`,
      description: '',
      hidden: false,
      trophyType: 'ACHIEVEMENT' as const,
      globalRarity,
    })),
  );
  return { id, platformGameId };
}

async function counts(userId: string, gameId: string) {
  const row = await db.userGame.findUniqueOrThrow({
    where: { userId_gameId: { userId, gameId } },
    select: {
      unlockedCommon: true,
      unlockedUncommon: true,
      unlockedRare: true,
      unlockedEpic: true,
    },
  });
  return [row.unlockedCommon, row.unlockedUncommon, row.unlockedRare, row.unlockedEpic];
}

describe('points rangés par jeu', () => {
  it('classe les taux comme le barème du site', async () => {
    for (const rarity of [null, -1, 0, 0.1, 4.99, 5, 19.99, 20, 50, 50.01, 100]) {
      const [row] = await db.$queryRaw<{ class: string }[]>`
        SELECT achievement_rarity_class(${rarity}::float8) AS class`;
      expect(row?.class, String(rarity)).toBe(rarityClassOf(rarity));
    }
  });

  it('suit une synchronisation, puis un nouveau succès', async () => {
    const userId = await player();
    const { id } = await game();
    await saveProgress(userId, id, [unlock(0), unlock(1)]);
    expect(await counts(userId, id)).toEqual([1, 1, 0, 0]);
    await saveProgress(
      userId,
      id,
      RATES.map((_, index) => unlock(index)),
    );
    expect(await counts(userId, id)).toEqual([1, 2, 1, 1]);
  });

  it('suit un taux qui change de classe et un succès retiré du catalogue', async () => {
    const userId = await player();
    const { id, platformGameId } = await game();
    await saveProgress(
      userId,
      id,
      RATES.map((_, index) => unlock(index)),
    );
    await saveRarities('PSN', new Map([[platformGameId, new Map([['0', 3]])]]));
    expect(await counts(userId, id)).toEqual([0, 2, 1, 2]);
    await db.achievement.deleteMany({ where: { gameId: id, platformAchievementId: '2' } });
    expect(await counts(userId, id)).toEqual([0, 2, 0, 2]);
  });

  it('suit un succès retiré au joueur et ne touche pas aux autres', async () => {
    const [first, second] = [await player(), await player()];
    const { id } = await game();
    for (const userId of [first, second]) await saveProgress(userId, id, [unlock(0), unlock(3)]);
    await db.userAchievement.deleteMany({
      where: { userId: first, achievement: { gameId: id, platformAchievementId: '3' } },
    });
    expect(await counts(first, id)).toEqual([1, 0, 0, 0]);
    expect(await counts(second, id)).toEqual([1, 0, 0, 1]);
  });

  it('suit une fusion de profils et un compte délié', async () => {
    const [target, source] = [await player('DISCORD'), await player()];
    const { id } = await game();
    await saveProgress(source, id, [unlock(1), unlock(2)]);
    const { provider, providerUserId } = await db.linkedAccount.findFirstOrThrow({
      where: { userId: source },
    });
    const merge = { sourceId: source, targetId: target, provider, providerUserId };
    expect(await mergeUsers(merge)).toBeNull();
    expect(await counts(target, id)).toEqual([0, 1, 1, 0]);
    expect(await unlinkAccount(target, 'PSN')).toBeNull();
    expect(await db.userGame.count({ where: { userId: target } })).toBe(0);
  });

  it('corrige un compte faussé, une fois par nuit', async () => {
    const userId = await player();
    const { id } = await game();
    await saveProgress(userId, id, [unlock(0)]);
    await db.userGame.update({
      where: { userId_gameId: { userId, gameId: id } },
      data: { unlockedEpic: 7 },
    });
    expect(await nightlyScoreCheck(new Date('2026-01-01T12:00:00Z'))).toBe(0);
    expect(await nightlyScoreCheck(new Date('2026-01-01T03:10:00Z'))).toBe(1);
    expect(await counts(userId, id)).toEqual([1, 0, 0, 0]);
    expect(await repairScoreCounts()).toBe(0);
  });
});
