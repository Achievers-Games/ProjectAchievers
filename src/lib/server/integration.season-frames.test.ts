import { describe, expect, it } from 'vitest';
import { db } from './db';
import { resolveIdentity } from './accounts';
import { identity, setupIntegration } from './test-helpers';
import { grantSeasonFrames } from './season-frames';

setupIntegration();
async function player() {
  const result = await resolveIdentity(identity(), null);
  if (!result.ok) throw new Error('Missing player');
  return result.userId;
}
async function frames(userId: string) {
  return (
    await db.userFrame.findMany({
      where: { userId },
      orderBy: { frame: 'asc' },
      select: { frame: true },
    })
  ).map((row) => row.frame);
}

describe('attribution des cadres de saison', () => {
  it('respecte les paliers, garde les cadres acquis et ne remplace pas le cadre équipé', async () => {
    const players = [];
    for (let i = 0; i < 4; i++) players.push(await player());
    const [below, fixed, almost, animated] = players;
    await db.user.update({ where: { id: animated }, data: { frame: 'collector' } });
    await db.user.update({ where: { id: fixed }, data: { isPublic: false } });
    const ranking = [
      { id: below, points: 499 },
      { id: fixed, points: 500 },
      { id: almost, points: 1999 },
      { id: animated, points: 2000 },
    ];
    expect((await grantSeasonFrames(ranking)).count).toBe(4);
    expect(await frames(below)).toEqual([]);
    expect(await frames(fixed)).toEqual(['scorpion-static']);
    expect(await frames(almost)).toEqual(['scorpion-static']);
    expect(await frames(animated)).toEqual(['scorpion', 'scorpion-static']);
    expect((await db.user.findUniqueOrThrow({ where: { id: animated } })).frame).toBe('collector');
    expect((await grantSeasonFrames(ranking)).count).toBe(0);
    await grantSeasonFrames(ranking.map((row) => ({ ...row, points: 0 })));
    expect(await frames(animated)).toEqual(['scorpion', 'scorpion-static']);
    expect((await grantSeasonFrames([])).count).toBe(0);
  });
});
