import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchLibrary,
  fetchOwnedApps,
  fetchOwnedGames,
  fetchTopAchievements,
  fetchUnlockList,
} from './steam-http';
import { SyncError } from './errors';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), quota: vi.fn() }));
vi.mock('../env', () => ({ env: () => ({ STEAM_API_KEY: 'test-key' }) }));
vi.mock('../steam-quota', () => ({ countSteamCall: mocks.quota }));
vi.mock('./errors', async (original) => ({
  ...(await original<typeof import('./errors')>()),
  fetchRetry: mocks.fetch,
}));
beforeEach(() => vi.resetAllMocks());
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('lectures de l’API Steam', () => {
  it('filtre les jeux possédés et additionne le temps hors ligne une seule fois', async () => {
    expect(await fetchOwnedApps('steam', [])).toEqual([]);
    expect(mocks.fetch).not.toHaveBeenCalled();
    mocks.fetch.mockResolvedValue(
      json({
        response: {
          games: [
            {
              appid: 42,
              name: 'Owned',
              playtime_forever: 10,
              playtime_disconnected: 5,
              family_shared: true,
            },
            { appid: 43, name: 'Unwanted' },
          ],
        },
      }),
    );
    expect(await fetchOwnedApps('steam', [42])).toEqual([
      {
        appid: 42,
        name: 'Owned',
        playtime_forever: 15,
        playtime_disconnected: 5,
        family_shared: true,
      },
    ]);
    const url = mocks.fetch.mock.calls[0]![0] as URL;
    expect(url.searchParams.get('appids_filter[0]')).toBe('42');
    expect(url.searchParams.get('include_family_licenses')).toBe('1');
    expect(url.searchParams.get('key')).toBe('test-key');
    expect(mocks.quota).toHaveBeenCalledExactlyOnceWith(url);
  });

  it('distingue une bibliothèque publique vide d’une bibliothèque privée', async () => {
    mocks.fetch
      .mockResolvedValueOnce(json({ response: { game_count: 0 } }))
      .mockResolvedValueOnce(json({ response: {} }));
    expect(await fetchLibrary('steam')).toEqual([]);
    await expect(fetchLibrary('steam')).rejects.toBeInstanceOf(SyncError);
  });

  it('ne garde que les jeux gratuits joués et ne duplique pas la bibliothèque principale', async () => {
    const owned = { appid: 42, name: 'Owned', playtime_forever: 10 };
    mocks.fetch.mockResolvedValueOnce(json({ response: { games: [owned] } })).mockResolvedValueOnce(
      json({
        response: {
          games: [
            owned,
            { appid: 43, name: 'Played free', playtime_forever: 2 },
            { appid: 44, name: 'Never played' },
          ],
        },
      }),
    );
    expect((await fetchOwnedGames('steam')).map((game) => game.appid)).toEqual([42, 43]);
  });

  it('lit les gros décomptes par lots de cent et attend leurs traitements avant le lot suivant', async () => {
    const order: string[] = [],
      sizes: number[] = [];
    mocks.fetch.mockImplementation(async (url: URL) => {
      const ids = [...url.searchParams]
        .filter(([key]) => key.startsWith('appids['))
        .map(([, value]) => Number(value));
      sizes.push(ids.length);
      order.push(`fetch-${ids[0]}`);
      expect(url.searchParams.get('max_achievements')).toBe('10000');
      return json({
        response: {
          games: ids.map((appid) => ({
            appid,
            total_achievements: 2,
            achievements: [{ name: 'A' }],
          })),
        },
      });
    });
    const counts = await fetchTopAchievements(
      'steam',
      Array.from({ length: 205 }, (_, i) => i + 1),
      async (id) => {
        await Promise.resolve();
        order.push(`handled-${id}`);
      },
    );
    expect(sizes).toEqual([100, 100, 5]);
    expect(counts.size).toBe(205);
    expect(counts.get(205)).toEqual({ unlocked: 1, total: 2 });
    expect(order.indexOf('fetch-101')).toBeGreaterThan(order.indexOf('handled-100'));
    expect(order.indexOf('fetch-201')).toBeGreaterThan(order.indexOf('handled-200'));
  });

  it('ne demande pas les lots suivants si un traitement échoue', async () => {
    mocks.fetch.mockResolvedValue(
      json({ response: { games: [{ appid: 1, total_achievements: 1 }] } }),
    );
    await expect(
      fetchTopAchievements(
        'steam',
        Array.from({ length: 101 }, (_, i) => i + 1),
        async () => {
          throw new Error('stop');
        },
      ),
    ).rejects.toThrow('stop');
    expect(mocks.fetch).toHaveBeenCalledOnce();
  });

  it('distingue un jeu sans statistiques, des succès privés et une remise à zéro confirmée', async () => {
    mocks.fetch
      .mockResolvedValueOnce(json({}, 400))
      .mockResolvedValueOnce(json({}, 403))
      .mockResolvedValueOnce(
        json({ playerstats: { achievements: [{ apiname: 'A', achieved: 0 }] } }),
      )
      .mockResolvedValueOnce(json({ playerstats: {} }));
    expect(await fetchUnlockList('steam', 42)).toEqual({ unlocks: [], cleared: false });
    await expect(fetchUnlockList('steam', 42)).rejects.toBeInstanceOf(SyncError);
    expect(await fetchUnlockList('steam', 42)).toEqual({ unlocks: [], cleared: true });
    expect(await fetchUnlockList('steam', 42)).toEqual({ unlocks: [], cleared: false });
  });

  it('refuse une liste illisible et garde une date absente distincte des dates fournies', async () => {
    mocks.fetch
      .mockResolvedValueOnce(json({ playerstats: { success: false } }))
      .mockResolvedValueOnce(json({ playerstats: { achievements: {} } }))
      .mockResolvedValueOnce(
        json({
          playerstats: {
            achievements: [
              { apiname: 'A', achieved: 1, unlocktime: 123 },
              { apiname: 'B', achieved: 1 },
            ],
          },
        }),
      );
    await expect(fetchUnlockList('steam', 42)).rejects.toThrow('indisponible');
    await expect(fetchUnlockList('steam', 42)).rejects.toThrow('illisible');
    expect((await fetchUnlockList('steam', 42)).unlocks).toEqual([
      { platformAchievementId: 'A', unlockedAt: new Date(123_000) },
      { platformAchievementId: 'B', unlockedAt: new Date(0) },
    ]);
  });
});
