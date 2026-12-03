import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import * as accounts from './accounts';
import { syncSteam } from './sync/steam-import';
import { PREFIX, setupIntegration } from './test-helpers';

const mocks = vi.hoisted(() => ({
  owned: vi.fn(),
  counts: vi.fn(),
  unlocks: vi.fn(),
  identity: vi.fn(),
  playing: vi.fn(),
}));
vi.mock('./sync/steam-http', async (original) => ({
  ...(await original<typeof import('./sync/steam-http')>()),
  fetchOwnedGames: mocks.owned,
  fetchTopAchievements: mocks.counts,
  fetchUnlocks: mocks.unlocks,
}));
vi.mock('./providers/steam', async (original) => ({
  ...(await original<typeof import('./providers/steam')>()),
  fetchSteamIdentity: mocks.identity,
  fetchPlayingGames: mocks.playing,
}));
setupIntegration();
beforeEach(() => {
  vi.resetAllMocks();
  mocks.identity.mockResolvedValue(null);
  mocks.playing.mockResolvedValue(new Map());
  mocks.unlocks.mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

const old = new Date(Date.now() - 25 * 60 * 60_000);
let sequence = 0;
async function fixture() {
  const user = await db.user.create({
    data: {
      handle: `${PREFIX}-${Math.random()}`,
      displayName: PREFIX,
      accounts: {
        create: {
          provider: 'STEAM',
          providerUserId: `${PREFIX}-${Math.random()}`,
          displayName: PREFIX,
        },
      },
    },
    include: { accounts: true },
  });
  async function game(linked = true) {
    const appid = 950_000_000 + ++sequence;
    const game = await db.game.create({
      data: {
        platform: 'STEAM',
        platformGameId: String(appid),
        slug: `${PREFIX}-${Math.random()}`,
        name: `${PREFIX} ${appid}`,
        totalAchievements: 1,
        headerUrl: 'https://test/header',
        schemaSyncedAt: new Date(),
        achievements: { create: { platformAchievementId: 'A', name: 'A' } },
      },
    });
    if (linked)
      await db.userGame.create({
        data: {
          userId: user.id,
          gameId: game.id,
          totalCount: 1,
          reportedUnlockedCount: 0,
          achievementsCheckedAt: old,
          playtimeMinutes: 10,
        },
      });
    return {
      id: game.id,
      appid,
      name: game.name,
      playtime_forever: 10,
      has_community_visible_stats: true,
    };
  }
  const progress = (gameId: string) =>
    db.userGame.findUniqueOrThrow({ where: { userId_gameId: { userId: user.id, gameId } } });
  const run = () =>
    syncSteam({
      userId: user.id,
      account: user.accounts[0]!,
      report: () => {},
      onUnlocked: () => {},
    });
  return { user, game, progress, run };
}

describe('dates de vérification de l’import Steam', () => {
  it('ne date ni un jeu absent d’un décompte partiel, ni un jeu absent de la bibliothèque', async () => {
    const { game, progress, run } = await fixture();
    const checked = await game(),
      missing = await game(),
      outside = await game();
    mocks.owned.mockResolvedValue([checked, missing]);
    mocks.counts.mockResolvedValue(new Map([[checked.appid, { unlocked: 0, total: 1 }]]));
    mocks.unlocks.mockRejectedValueOnce(new Error('missing game unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await run()).toEqual({ games: 1, achievements: 0 });
    expect(Date.now() - (await progress(checked.id)).achievementsCheckedAt!.getTime()).toBeLessThan(
      60_000,
    );
    expect((await progress(missing.id)).achievementsCheckedAt).toEqual(old);
    expect((await progress(outside.id)).achievementsCheckedAt).toEqual(old);
    expect(log).toHaveBeenCalled();
  });

  it('retente un jeu illisible même si Steam avait fourni son décompte', async () => {
    const { game, progress, run } = await fixture();
    const checked = await game(),
      failed = await game();
    mocks.owned.mockResolvedValue([checked, failed]);
    mocks.counts
      .mockResolvedValueOnce(
        new Map([
          [checked.appid, { unlocked: 0, total: 1 }],
          [failed.appid, { unlocked: 1, total: 1 }],
        ]),
      )
      .mockRejectedValueOnce(new Error('counts unavailable'));
    mocks.unlocks.mockRejectedValueOnce(new Error('player achievements unavailable'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await run()).toEqual({ games: 1, achievements: 0 });
    expect((await progress(failed.id)).achievementsCheckedAt).toEqual(old);
    mocks.unlocks.mockClear();
    expect(await run()).toEqual({ games: 2, achievements: 0 });
    expect(mocks.unlocks).toHaveBeenCalledExactlyOnceWith(expect.any(String), failed.appid);
    expect((await progress(failed.id)).achievementsCheckedAt!.getTime()).toBeGreaterThan(
      old.getTime(),
    );
  });

  it('n’actualise aucun jeu ancien quand une bibliothèque vide reçoit un décompte vide', async () => {
    const { game, progress, run } = await fixture();
    const previous = await game();
    mocks.owned.mockResolvedValue([]);
    mocks.counts.mockResolvedValue(new Map());
    expect(await run()).toEqual({ games: 0, achievements: 0 });
    expect((await progress(previous.id)).achievementsCheckedAt).toEqual(old);
  });

  it('ajoute un jeu déjà au catalogue sans relire ses succès quand le décompte confirme zéro', async () => {
    const { game, progress, run } = await fixture();
    const fresh = await game(false);
    mocks.owned.mockResolvedValue([fresh]);
    mocks.counts.mockResolvedValue(new Map([[fresh.appid, { unlocked: 0, total: 1 }]]));
    expect(await run()).toEqual({ games: 1, achievements: 0 });
    expect(await progress(fresh.id)).toMatchObject({
      unlockedCount: 0,
      totalCount: 1,
      playtimeMinutes: 10,
    });
    expect(mocks.unlocks).not.toHaveBeenCalled();
  });

  it('conserve le résultat d’import si l’enregistrement de l’apparence échoue', async () => {
    const { user, game, progress, run } = await fixture();
    const checked = await game();
    mocks.owned.mockResolvedValue([checked]);
    mocks.counts.mockResolvedValue(new Map([[checked.appid, { unlocked: 0, total: 1 }]]));
    mocks.identity.mockResolvedValue({
      provider: 'STEAM',
      providerUserId: user.accounts[0]!.providerUserId,
      displayName: 'New name',
      avatarUrl: 'https://test/avatar',
    });
    vi.spyOn(accounts, 'applyAccountLook').mockRejectedValueOnce(
      new Error('appearance unavailable'),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await run()).toEqual({ games: 1, achievements: 0 });
    expect((await progress(checked.id)).achievementsCheckedAt!.getTime()).toBeGreaterThan(
      old.getTime(),
    );
  });
});
