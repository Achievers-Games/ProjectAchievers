import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  collectors: vi.fn(),
  stats: vi.fn(),
  frames: vi.fn(),
  rewards: vi.fn(),
}));
vi.mock('./queries', () => ({ allCollectors: mocks.collectors }));
vi.mock('./queries/season', () => ({ seasonStats: mocks.stats }));
vi.mock('./db', () => ({ db: { userFrame: { createMany: mocks.frames } } }));
vi.mock('./season', () => ({ grantSeasonRewards: mocks.rewards }));

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-03T12:00:00Z'));
  mocks.collectors.mockResolvedValue([]);
  mocks.stats.mockResolvedValue({ ranking: [], unlocked: 0 });
  mocks.frames.mockResolvedValue({ count: 0 });
  mocks.rewards.mockResolvedValue({ frames: 0, titles: 0, banners: 0 });
});
afterEach(() => vi.useRealTimers());

describe('attribution périodique des cadres', () => {
  it('fait attendre les appels concurrents au même calcul', async () => {
    let finish!: (rows: []) => void;
    mocks.collectors.mockReturnValueOnce(new Promise<[]>((resolve) => (finish = resolve)));
    const { grantFramesThrottled } = await import('./frames');
    const first = grantFramesThrottled(),
      second = grantFramesThrottled();
    expect(mocks.collectors).toHaveBeenCalledOnce();
    finish([]);
    await Promise.all([first, second]);
    expect(mocks.frames).toHaveBeenCalledOnce();
    expect(mocks.rewards).toHaveBeenCalledOnce();
  });

  it('retente immédiatement après une erreur, puis attend une demi-heure après réussite', async () => {
    mocks.collectors.mockRejectedValueOnce(new Error('offline'));
    const { grantFramesThrottled } = await import('./frames');
    await expect(grantFramesThrottled()).rejects.toThrow('offline');
    await grantFramesThrottled();
    expect(mocks.collectors).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(29 * 60_000);
    await grantFramesThrottled();
    expect(mocks.collectors).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_001);
    await grantFramesThrottled();
    expect(mocks.collectors).toHaveBeenCalledTimes(3);
  });
});
