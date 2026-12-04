import { beforeEach, describe, expect, it, vi } from 'vitest';
import { allTitles, fetchPsnTexts, readPsnTitle } from './psn-reader';
import { fetchPages, fetchTitleRarities, fetchXboxPlaytime, readTitle } from './xbox-reader';

const mocks = vi.hoisted(() => ({
  titles: vi.fn(),
  trophies: vi.fn(),
  earned: vi.fn(),
  groups: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock('psn-api', () => ({
  getUserTitles: mocks.titles,
  getTitleTrophies: mocks.trophies,
  getUserTrophiesEarnedForTitle: mocks.earned,
  getTitleTrophyGroups: mocks.groups,
}));
vi.mock('../providers/psn', () => ({
  psnAuthorization: async () => ({ accessToken: 'test-token' }),
}));
vi.mock('./errors', async (original) => ({
  ...(await original<typeof import('./errors')>()),
  fetchRetry: mocks.fetch,
}));
beforeEach(() => vi.resetAllMocks());
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const session = { authorization: 'test-auth', xuid: 'test-xuid', gamertag: 'Test' };

describe('lecture des titres et trophées PSN', () => {
  it('suit les curseurs annoncés par Sony au lieu de sauter une page', async () => {
    mocks.titles
      .mockResolvedValueOnce({ trophyTitles: [{ npCommunicationId: 'first' }], nextOffset: 23 })
      .mockResolvedValueOnce({ trophyTitles: [{ npCommunicationId: 'second' }] });
    expect(await allTitles('account')).toHaveLength(2);
    expect(mocks.titles.mock.calls.map((call) => call[2].offset)).toEqual([0, 23]);
  });

  it('refuse une pagination immobile sans renvoyer une bibliothèque partielle', async () => {
    mocks.titles.mockResolvedValue({ trophyTitles: [], nextOffset: 23 });
    await expect(allTitles('account')).rejects.toThrow('sans progression');
    expect(mocks.titles).toHaveBeenCalledTimes(2);
  });

  it('conserve le diagnostic de trophées privés avant de lire la liste', async () => {
    mocks.titles.mockResolvedValue({ error: { code: 2240526 } });
    await expect(allTitles('account')).rejects.toMatchObject({ message: 'sync_psn_private' });
  });

  it('relit les textes PS4 si le service PS5 ne les fournit pas, dans la langue demandée', async () => {
    mocks.trophies.mockResolvedValueOnce({}).mockResolvedValueOnce({
      trophies: [{ trophyId: 0, trophyName: 'Name', trophyDetail: 'Details' }],
    });
    expect(await fetchPsnTexts('game', 'en')).toEqual([
      { platformAchievementId: '0', name: 'Name', description: 'Details' },
    ]);
    expect(mocks.trophies.mock.calls.map((call) => call[3].npServiceName)).toEqual([
      'trophy2',
      'trophy',
    ]);
    expect(mocks.trophies.mock.calls[1]![3].headerOverrides).toEqual({
      'Accept-Language': 'en-US',
    });
  });

  it('garde le catalogue et les déblocages si les seuls noms de groupes sont indisponibles', async () => {
    mocks.trophies.mockResolvedValue({ hasTrophyGroups: true, trophies: [{ trophyId: 0 }] });
    mocks.earned.mockResolvedValue({ trophies: [{ trophyId: 0, earned: true }] });
    mocks.groups.mockRejectedValue(new Error('group names unavailable'));
    const result = await readPsnTitle('account', {
      npCommunicationId: 'game',
      npServiceName: 'trophy2',
    } as never);
    expect(result.catalog.trophies).toHaveLength(1);
    expect(result.progress.trophies).toHaveLength(1);
    expect(result.groups).toBeNull();
  });
});

describe('lecture des succès Xbox', () => {
  it('assemble les pages avec leur jeton et leur version de contrat', async () => {
    mocks.fetch
      .mockResolvedValueOnce(
        json({ achievements: [{ id: 'A' }], pagingInfo: { continuationToken: 'next token' } }),
      )
      .mockResolvedValueOnce(json({ achievements: [{ id: 'B' }] }));
    expect(await fetchPages(session, '42')).toEqual([{ id: 'A' }, { id: 'B' }]);
    expect((mocks.fetch.mock.calls[0]![0] as URL).searchParams.has('continuationToken')).toBe(
      false,
    );
    expect((mocks.fetch.mock.calls[1]![0] as URL).searchParams.get('continuationToken')).toBe(
      'next token',
    );
    expect(mocks.fetch.mock.calls[1]![1].headers).toMatchObject({
      Authorization: 'test-auth',
      'x-xbl-contract-version': '2',
    });
  });

  it('arrête une pagination qui répète son jeton', async () => {
    mocks.fetch.mockImplementation(async () =>
      json({ achievements: [], pagingInfo: { continuationToken: 'same' } }),
    );
    await expect(fetchPages(session, '42')).rejects.toThrow('sans progression');
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it('propage une panne Xbox 360 au lieu de produire des déblocages vides', async () => {
    mocks.fetch.mockImplementation(async (url: URL, init: RequestInit) => {
      if ((init.headers as Record<string, string>)['x-xbl-contract-version'] === '2')
        return json({ achievements: [] });
      return String(url).includes('titleachievements')
        ? json({ achievements: [{ id: 1, name: 'A' }] })
        : json({}, 503);
    });
    await expect(readTitle(session, '42', new Date())).rejects.toThrow('503');
  });

  it('ne fournit pas un catalogue vide quand aucun service ne décrit les succès annoncés', async () => {
    mocks.fetch.mockImplementation(async () => json({ achievements: [] }));
    await expect(readTitle(session, '42', new Date())).rejects.toThrow(
      'catalogue de succès indisponible',
    );
  });

  it('lit le catalogue Xbox 360 et emploie la date de repli quand un déblocage est sans date', async () => {
    const date = new Date('2026-01-01T12:00:00Z');
    mocks.fetch.mockImplementation(async (url: URL, init: RequestInit) => {
      if ((init.headers as Record<string, string>)['x-xbl-contract-version'] === '2')
        return json({ achievements: [] });
      return json({
        achievements: String(url).includes('titleachievements')
          ? [{ id: 1, name: 'A', gamerscore: 10 }]
          : [{ id: 1 }],
      });
    });
    const result = await readTitle(session, '42', date);
    expect(result.achievements).toMatchObject([
      { platformAchievementId: '1', name: 'A', points: 10 },
    ]);
    expect(result.unlocks).toEqual([{ platformAchievementId: '1', unlockedAt: date }]);
  });

  it('n’appelle pas les services Xbox 360 si le catalogue moderne est disponible', async () => {
    const date = new Date('2026-01-01T12:00:00Z');
    mocks.fetch.mockResolvedValue(
      json({ achievements: [{ id: 'A', name: 'A', progressState: 'Achieved' }] }),
    );
    const result = await readTitle(session, '42', date);
    expect(result.unlocks).toEqual([{ platformAchievementId: 'A', unlockedAt: date }]);
    expect(mocks.fetch).toHaveBeenCalledOnce();
  });

  it('lit les taux d’un jeu au contrat 4 et écarte les valeurs absentes ou hors bornes', async () => {
    mocks.fetch
      .mockResolvedValueOnce(
        json({
          achievements: [
            { id: '1', rarity: { currentPercentage: 1.5 } },
            { id: 2, rarity: { currentPercentage: 60 } },
            { id: '3' },
            { id: '4', rarity: { currentPercentage: 140 } },
          ],
          pagingInfo: { continuationToken: 'next' },
        }),
      )
      .mockResolvedValueOnce(
        json({ achievements: [{ id: '5', rarity: { currentPercentage: 0 } }] }),
      );
    expect(await fetchTitleRarities(session, '42')).toEqual(
      new Map([
        ['1', 1.5],
        ['2', 60],
        ['5', 0],
      ]),
    );
    const [url, init] = mocks.fetch.mock.calls[0]!;
    expect((init.headers as Record<string, string>)['x-xbl-contract-version']).toBe('4');
    expect(String(url)).toContain('titleId=42');
    expect(String(mocks.fetch.mock.calls[1]![0])).toContain('continuationToken=next');
  });

  it('arrête une pagination de taux qui tourne en rond en gardant ce qui est lu', async () => {
    mocks.fetch.mockImplementation(async () =>
      json({
        achievements: [{ id: '1', rarity: { currentPercentage: 3 } }],
        pagingInfo: { continuationToken: 'same' },
      }),
    );
    expect(await fetchTitleRarities(session, '42')).toEqual(new Map([['1', 3]]));
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it('signale une panne des taux Xbox au lieu de rendre une liste vide', async () => {
    mocks.fetch.mockResolvedValue(json({}, 400));
    await expect(fetchTitleRarities(session, '42')).rejects.toThrow('400');
  });

  it('demande le temps du seul compte et des seuls titres du lot', async () => {
    mocks.fetch.mockResolvedValue(
      json({
        statlistscollection: [{ stats: [{ titleid: '42', name: 'MinutesPlayed', value: '15' }] }],
      }),
    );
    expect(await fetchXboxPlaytime(session, ['42', '43'])).toEqual(new Map([['42', 15]]));
    expect(JSON.parse(mocks.fetch.mock.calls[0]![1].body)).toEqual({
      arrangebyfield: 'xuid',
      xuids: ['test-xuid'],
      stats: [
        { name: 'MinutesPlayed', titleid: '42' },
        { name: 'MinutesPlayed', titleid: '43' },
      ],
    });
  });
});
