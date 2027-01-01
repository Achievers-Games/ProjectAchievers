import 'dotenv/config';
import { expect, it } from 'vitest';
import type { Platform } from '#prisma';
import { cardFrames } from './booster-art';
import { db } from './db';
import { upsertGame } from './sync/store';
import { PREFIX, setupIntegration } from './test-helpers';

setupIntegration();

it('prend la version où le joueur est le plus avancé, et sa progression', async () => {
  const user = await db.user.create({
    data: { handle: `${PREFIX}-${Math.random()}`.slice(0, 30), displayName: PREFIX },
  });
  const familyKey = `${PREFIX}-tirage-${Math.random()}`;
  const version = async (platform: Platform, family: string, completion?: number) => {
    const { id } = await upsertGame({
      name: `${PREFIX} tirage`,
      platform,
      platformGameId: `${PREFIX}-${Math.random()}`,
    });
    await db.game.update({
      where: { id },
      data: { familyKey: family, totalAchievements: 20, tags: [1667, 3978], tier: 3 },
    });
    if (completion !== undefined)
      await db.userGame.create({
        data: { userId: user.id, gameId: id, completion, unlockedCount: completion / 5 },
      });
  };
  await version('STEAM', familyKey, 10);
  await version('XBOX', familyKey, 50);
  await version('STEAM', `${familyKey}-neuf`);

  const frames = await cardFrames(user.id, [familyKey, `${familyKey}-neuf`]);
  expect(frames.get(familyKey)).toMatchObject({
    platform: 'XBOX',
    theme: 'shadow',
    tier: 3,
    totalAchievements: 20,
    progress: { completion: 50, unlockedCount: 10 },
  });
  expect(frames.get(`${familyKey}-neuf`)?.progress).toBeNull();
  expect((await cardFrames(user.id, [])).size).toBe(0);
});
