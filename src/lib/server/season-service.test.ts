import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SEASON } from '#lib/season';
import type { SeasonStats } from './queries/season';
import { invalidatePublicCache } from './public-cache';
import {
  currentSeasonStats,
  rewardedSeasonStats,
  seasonFacts,
  seasonFactsFrom,
  publicSeasonRanking,
  grantSeasonRewards,
} from './season';

const mocks = vi.hoisted(() => ({
  stats: vi.fn(),
  frames: vi.fn(),
  titles: vi.fn(),
  banners: vi.fn(),
}));
vi.mock('./queries/season', () => ({ seasonStats: mocks.stats }));
vi.mock('./season-frames', () => ({ grantSeasonFrames: mocks.frames }));
vi.mock('./titles', () => ({ grantSeasonTitles: mocks.titles }));
vi.mock('./season-banners', () => ({ grantSeasonBanners: mocks.banners }));

const player = (id: string, points: number, isPublic = true): SeasonStats['ranking'][number] => ({
  id,
  handle: id,
  displayName: id,
  avatarUrl: null,
  avatarMotionUrl: null,
  frame: null,
  frameMotionUrl: null,
  isPublic,
  points,
  ignored: 0,
});
const snapshot = (): SeasonStats => ({
  unlocked: SEASON.goal,
  ranking: [player('private', 2000, false), player('public', 500), player('spectator', 0)],
});

beforeEach(() => {
  vi.resetAllMocks();
  invalidatePublicCache();
  mocks.stats.mockImplementation(async () => snapshot());
  for (const grant of [mocks.frames, mocks.titles, mocks.banners])
    grant.mockResolvedValue({ count: 0 });
});

describe('service commun de saison', () => {
  it('partage la lecture entre les points personnels et les routes de récompenses', async () => {
    const now = SEASON.startsAt.getTime() + 1;
    const [stats, facts, rewarded] = await Promise.all([
      currentSeasonStats(),
      seasonFacts('private', now),
      rewardedSeasonStats(),
    ]);
    expect(stats).toBe(rewarded);
    expect(mocks.stats).toHaveBeenCalledOnce();
    expect(facts).toMatchObject({ points: 2000, rank: null, goalReached: true });
    expect(mocks.banners).toHaveBeenCalledWith(stats.ranking, true);
  });

  it('attend une seule attribution pour des chargements simultanés', async () => {
    let finish!: (value: { count: number }) => void;
    mocks.frames.mockReturnValue(new Promise<{ count: number }>((resolve) => (finish = resolve)));
    let completed = false;
    const first = rewardedSeasonStats().then((value) => {
      completed = true;
      return value;
    });
    const second = rewardedSeasonStats();
    await vi.waitFor(() => expect(mocks.frames).toHaveBeenCalledOnce());
    expect(completed).toBe(false);
    finish({ count: 1 });
    expect(await first).toBe(await second);
    await rewardedSeasonStats();
    expect(mocks.frames).toHaveBeenCalledOnce();
    expect(mocks.titles).toHaveBeenCalledOnce();
    expect(mocks.banners).toHaveBeenCalledOnce();
  });

  it('retente une attribution échouée sans relire un classement encore valide', async () => {
    mocks.frames.mockRejectedValueOnce(new Error('database offline'));
    await expect(rewardedSeasonStats()).rejects.toThrow('database offline');
    await rewardedSeasonStats();
    expect(mocks.stats).toHaveBeenCalledOnce();
    expect(mocks.frames).toHaveBeenCalledTimes(2);
  });

  it('relit les points et attribue les nouveaux gains après invalidation', async () => {
    const initial = snapshot(),
      updated = snapshot();
    updated.ranking[1]!.points = 2000;
    mocks.stats.mockResolvedValueOnce(initial).mockResolvedValueOnce(updated);
    await rewardedSeasonStats();
    expect((await seasonFacts('public', SEASON.startsAt.getTime()))?.points).toBe(500);
    invalidatePublicCache();
    expect((await seasonFacts('public', SEASON.startsAt.getTime()))?.points).toBe(2000);
    expect(await rewardedSeasonStats()).toBe(updated);
    expect(mocks.stats).toHaveBeenCalledTimes(2);
    expect(mocks.frames).toHaveBeenCalledTimes(2);
  });

  it('ne lit pas la saison avant son ouverture et conserve ses bornes et rangs', async () => {
    const start = SEASON.startsAt.getTime(),
      end = SEASON.endsAt.getTime();
    expect(await seasonFacts('public', start - 1)).toBeNull();
    expect(mocks.stats).not.toHaveBeenCalled();
    expect(seasonFactsFrom(snapshot(), 'public', SEASON, start)).toMatchObject({
      points: 500,
      rank: 1,
      ended: false,
      startsAt: start,
      endsAt: end,
      tiers: SEASON.tiers,
    });
    expect(seasonFactsFrom(snapshot(), 'missing', SEASON, end)).toMatchObject({
      points: 0,
      rank: null,
      ended: true,
    });
  });

  it('ne publie ni les profils privés, ni les identifiants internes, ni les rafales', () => {
    const stats = snapshot();
    stats.ranking.push(...Array.from({ length: 15 }, (_, i) => player(`more-${i}`, 100)));
    const rows = publicSeasonRanking(stats);
    expect(rows).toHaveLength(10);
    expect(rows[0]?.handle).toBe('public');
    for (const row of rows) {
      expect(row).not.toHaveProperty('id');
      expect(row).not.toHaveProperty('ignored');
      expect(row).not.toHaveProperty('isPublic');
    }
    expect(rows.some((row) => row.handle === 'private' || row.handle === 'spectator')).toBe(false);
  });

  it('regroupe les trois gains en conservant leurs nombres attribués', async () => {
    mocks.frames.mockResolvedValue({ count: 2 });
    mocks.titles.mockResolvedValue({ count: 1 });
    mocks.banners.mockResolvedValue({ count: 1 });
    expect(await grantSeasonRewards(snapshot().ranking, false)).toEqual({
      frames: 2,
      titles: 1,
      banners: 1,
    });
    expect(mocks.banners).toHaveBeenCalledWith(snapshot().ranking, false);
  });
});
