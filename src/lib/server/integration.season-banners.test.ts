import { describe, expect, it } from 'vitest';
import { db } from './db';
import { resolveIdentity } from './accounts';
import { identity, setupIntegration } from './test-helpers';
import { grantSeasonBanners } from './season-banners';
import { SEASON_BANNER_REWARD } from '#lib/season';
import { actions } from '../../routes/u/[handle]/+page.server';

setupIntegration();
async function player() {
  const result = await resolveIdentity(identity(), null);
  if (!result.ok) throw new Error('Missing player');
  return db.user.findUniqueOrThrow({ where: { id: result.userId } });
}
describe('récompense coop de saison', () => {
  it('attend l’objectif, récompense les contributeurs privés et conserve leurs choix et gains', async () => {
    const active = await player();
    const privatePlayer = await player();
    const spectator = await player();
    await db.user.update({
      where: { id: privatePlayer.id },
      data: { isPublic: false, bannerOff: true },
    });
    const ranking = [
      { id: active.id, points: 5 },
      { id: privatePlayer.id, points: 25 },
      { id: spectator.id, points: 0 },
    ];
    expect(await grantSeasonBanners(ranking, false)).toEqual({ count: 0 });
    expect(await grantSeasonBanners(ranking, true)).toEqual({ count: 2 });
    expect(await grantSeasonBanners(ranking, true)).toEqual({ count: 0 });
    expect(await db.userBanner.count({ where: { userId: spectator.id } })).toBe(0);
    const profile = await db.user.findUniqueOrThrow({ where: { id: privatePlayer.id } });
    expect(profile.bannerReward).toBeNull();
    expect(profile.bannerOff).toBe(true);
    await grantSeasonBanners(
      ranking.map((row) => ({ ...row, points: 0 })),
      false,
    );
    expect(
      await db.userBanner.count({ where: { userId: active.id, banner: SEASON_BANNER_REWARD } }),
    ).toBe(1);
  });
  it('interdit un équipement sans gain, puis équipe le gain et permet de revenir au mode sobre', async () => {
    const user = await player();
    const event = (entries: Record<string, string>) => ({
      locals: { user },
      params: { handle: user.handle },
      request: new Request(`http://localhost/u/${user.handle}`, {
        method: 'POST',
        body: new URLSearchParams(entries),
      }),
    });
    const equip = () => actions.lookReward!(event({ banner: SEASON_BANNER_REWARD }) as never);
    expect(await equip()).toMatchObject({ status: 403 });
    await grantSeasonBanners([{ id: user.id, points: 5 }], true);
    expect(await equip()).toHaveProperty('success');
    expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({
      bannerReward: SEASON_BANNER_REWARD,
      bannerEditionId: null,
      bannerOff: false,
    });
    await actions.look!(event({ cible: 'banniere', mode: 'off' }) as never);
    expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({
      bannerReward: null,
      bannerOff: true,
    });
    expect(await db.userBanner.count({ where: { userId: user.id } })).toBe(1);
  });
});
