import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEASON, SEASON_BANNER_REWARD, SEASON_TITLE_REWARD } from '#lib/season';
import { db } from './db';
import { resolveIdentity } from './accounts';
import { identity, setupIntegration } from './test-helpers';
import { invalidatePublicCache } from './public-cache';
import { rewardedSeasonStats } from './season';
import * as seasonQueries from './queries/season';

setupIntegration();
beforeEach(invalidatePublicCache);
afterEach(() => vi.restoreAllMocks());

async function player(isPublic = true) {
  const resolved = await resolveIdentity(identity(), null);
  if (!resolved.ok) throw new Error('Missing player');
  return db.user.update({
    where: { id: resolved.userId },
    data: { isPublic, frame: 'collector', profileTitle: 'older-title', bannerOff: true },
  });
}

async function ranking() {
  const privatePlayer = await player(false),
    publicPlayer = await player(),
    spectator = await player();
  const rows = [
    { user: privatePlayer, points: 500 },
    { user: publicPlayer, points: 2000 },
    { user: spectator, points: 0 },
  ].map(({ user, points }) => ({
    id: user.id,
    handle: user.handle,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    avatarMotionUrl: user.avatarMotionUrl,
    frame: user.frame,
    frameMotionUrl: user.frameMotionUrl,
    isPublic: user.isPublic,
    points,
    ignored: 0,
  }));
  return {
    privatePlayer,
    publicPlayer,
    spectator,
    stats: { unlocked: SEASON.goal, ranking: rows },
  };
}

describe('attribution partagée des récompenses de saison', () => {
  it('attribue aux profils privés, conserve les apparences équipées et ne perd aucun gain', async () => {
    const { privatePlayer, publicPlayer, spectator, stats } = await ranking();
    const read = vi.spyOn(seasonQueries, 'seasonStats').mockResolvedValue(stats);
    const frames = vi.spyOn(db.userFrame, 'createMany');
    const titles = vi.spyOn(db.userTitle, 'createMany');
    const banners = vi.spyOn(db.userBanner, 'createMany');
    await Promise.all([rewardedSeasonStats(), rewardedSeasonStats(), rewardedSeasonStats()]);
    expect(read).toHaveBeenCalledOnce();
    expect(frames).toHaveBeenCalledOnce();
    expect(titles).toHaveBeenCalledOnce();
    expect(banners).toHaveBeenCalledOnce();
    for (const user of [privatePlayer, publicPlayer]) {
      expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({
        frame: 'collector',
        profileTitle: 'older-title',
        bannerOff: true,
        bannerReward: null,
      });
      expect(
        await db.userTitle.findUnique({
          where: { userId_title: { userId: user.id, title: SEASON_TITLE_REWARD } },
        }),
      ).not.toBeNull();
      expect(
        await db.userBanner.findUnique({
          where: { userId_banner: { userId: user.id, banner: SEASON_BANNER_REWARD } },
        }),
      ).not.toBeNull();
    }
    expect(await db.userFrame.count({ where: { userId: privatePlayer.id } })).toBe(1);
    expect(await db.userFrame.count({ where: { userId: publicPlayer.id } })).toBe(2);
    expect(await db.userBanner.count({ where: { userId: spectator.id } })).toBe(0);
    read.mockResolvedValue({
      unlocked: 0,
      ranking: stats.ranking.map((row) => ({ ...row, points: 0 })),
    });
    invalidatePublicCache();
    await rewardedSeasonStats();
    expect(await db.userFrame.count({ where: { userId: publicPlayer.id } })).toBe(2);
    expect(await db.userBanner.count({ where: { userId: privatePlayer.id } })).toBe(1);
  });

  it('reprend une attribution interrompue sans doublonner les gains déjà écrits', async () => {
    const { privatePlayer, publicPlayer, stats } = await ranking();
    vi.spyOn(seasonQueries, 'seasonStats').mockResolvedValue(stats);
    vi.spyOn(db.userTitle, 'createMany').mockRejectedValueOnce(new Error('temporary failure'));
    await expect(rewardedSeasonStats()).rejects.toThrow('temporary failure');
    await rewardedSeasonStats();
    const where = { userId: { in: [privatePlayer.id, publicPlayer.id] } };
    expect(await db.userFrame.count({ where })).toBe(3);
    expect(await db.userTitle.count({ where })).toBe(2);
    expect(await db.userBanner.count({ where })).toBe(2);
  });
});
