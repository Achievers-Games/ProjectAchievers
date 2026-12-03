import { describe, expect, it } from 'vitest';
import { db } from './db';
import { resolveIdentity } from './accounts';
import { identity, setupIntegration } from './test-helpers';
import { grantSeasonTitles, equipProfileTitle } from './titles';
import { SEASON_TITLE_REWARD } from '#lib/season';
import { userProfile } from './queries';

setupIntegration();
async function player() {
  const result = await resolveIdentity(identity(), null);
  if (!result.ok) throw new Error('Missing player');
  return db.user.findUniqueOrThrow({ where: { id: result.userId } });
}
describe('titre Premier sang de Finish Them', () => {
  it('débloque à 100 points, même en privé, et conserve le titre sans remplacer celui porté', async () => {
    const below = await player(),
      reached = await player(),
      veteran = await player();
    await db.user.update({ where: { id: reached.id }, data: { isPublic: false } });
    await db.user.update({ where: { id: veteran.id }, data: { profileTitle: 'older-title' } });
    const ranking = [
      { id: below.id, points: 99 },
      { id: reached.id, points: 100 },
      { id: veteran.id, points: 2000 },
    ];
    expect(await grantSeasonTitles(ranking)).toEqual({ count: 2 });
    expect(await db.userTitle.count({ where: { userId: below.id } })).toBe(0);
    expect(
      (await db.user.findUniqueOrThrow({ where: { id: reached.id } })).profileTitle,
    ).toBeNull();
    expect((await db.user.findUniqueOrThrow({ where: { id: veteran.id } })).profileTitle).toBe(
      'older-title',
    );
    expect(await grantSeasonTitles(ranking)).toEqual({ count: 0 });
    await grantSeasonTitles(ranking.map((row) => ({ ...row, points: 0 })));
    expect(
      await db.userTitle.count({ where: { userId: reached.id, title: SEASON_TITLE_REWARD } }),
    ).toBe(1);
    expect(await grantSeasonTitles([])).toEqual({ count: 0 });
  });
  it('refuse les titres non acquis, équipe sous le pseudo et permet de retirer sans perdre le gain', async () => {
    const user = await player();
    expect(await equipProfileTitle(user.id, SEASON_TITLE_REWARD)).toBe(false);
    await grantSeasonTitles([{ id: user.id, points: 100 }]);
    expect(await equipProfileTitle(user.id, 'not-a-title')).toBe(false);
    expect(await equipProfileTitle(user.id, SEASON_TITLE_REWARD)).toBe(true);
    expect((await userProfile(user.handle, null))?.user.profileTitle).toBe(SEASON_TITLE_REWARD);
    expect(await equipProfileTitle(user.id, '')).toBe(true);
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).profileTitle).toBeNull();
    expect(await db.userTitle.count({ where: { userId: user.id } })).toBe(1);
  });
});
