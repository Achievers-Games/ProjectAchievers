import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchGame, fetchGames } from './retro-reader';
import {
  fetchCharacterUnlocks,
  fetchSc2Profiles,
  fetchSc2Unlocks,
  fetchWowCatalog,
} from './blizzard-reader';

const mocks = vi.hoisted(() => ({ retro: vi.fn(), blizzard: vi.fn() }));
vi.mock('../providers/retro', () => ({ retroGet: mocks.retro }));
vi.mock('../providers/blizzard', () => ({ blizzardGet: mocks.blizzard }));
beforeEach(() => vi.resetAllMocks());
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('lecture RetroAchievements', () => {
  it('suit les pages réellement reçues et déduplique les jeux', async () => {
    mocks.retro
      .mockResolvedValueOnce(json({ Total: 4, Results: [{ GameID: 1 }, { GameID: 2 }] }))
      .mockResolvedValueOnce(json({ Total: 4, Results: [{ GameID: 2 }, { GameID: 3 }] }));
    expect(await fetchGames('player')).toEqual([{ GameID: 1 }, { GameID: 2 }, { GameID: 3 }]);
    expect(mocks.retro.mock.calls.map((call) => call[1].o)).toEqual([0, 2]);
  });

  it('arrête une pagination répétée', async () => {
    mocks.retro.mockImplementation(async () => json({ Total: 5, Results: [{ GameID: 1 }] }));
    await expect(fetchGames('player')).rejects.toThrow('sans progression');
    expect(mocks.retro).toHaveBeenCalledTimes(2);
  });

  it('refuse une fin de liste prématurée', async () => {
    mocks.retro
      .mockResolvedValueOnce(json({ Total: 2, Results: [{ GameID: 1 }] }))
      .mockResolvedValueOnce(json({ Total: 2, Results: [] }));
    await expect(fetchGames('player')).rejects.toThrow('incomplète');
  });

  it('distingue une bibliothèque vide d’une réponse sans liste', async () => {
    mocks.retro
      .mockResolvedValueOnce(json({ Total: 0, Results: [] }))
      .mockResolvedValueOnce(json({}));
    expect(await fetchGames('player')).toEqual([]);
    await expect(fetchGames('player')).rejects.toThrow('indisponible');
  });

  it.each([null, {}, { Achievements: {} }, { Achievements: [] }])(
    'refuse un catalogue absent : %j',
    async (body) => {
      mocks.retro.mockResolvedValue(json(body));
      await expect(fetchGame('player', 1)).rejects.toThrow('catalogue');
    },
  );

  it('transmet les erreurs HTTP au lieu de renvoyer une liste vide', async () => {
    mocks.retro.mockResolvedValue(json({}, 503));
    await expect(fetchGames('player')).rejects.toThrow('503');
    await expect(fetchGame('player', 1)).rejects.toThrow('503');
  });
});

describe('lecture Blizzard', () => {
  it('exclut les catégories de guilde du catalogue WoW', async () => {
    mocks.blizzard.mockImplementation(async (path: string) => {
      if (path.endsWith('/index'))
        return json({ categories: [{ id: 1 }, { id: 2 }], guild_categories: [{ id: 2 }] });
      return json({ achievements: [{ id: 7, name: { fr_FR: 'Victoire' } }] });
    });
    expect(await fetchWowCatalog()).toEqual(new Map([[7, 'Victoire']]));
    expect(mocks.blizzard.mock.calls.map((call) => call[0])).toEqual([
      '/data/wow/achievement-category/index',
      '/data/wow/achievement-category/1',
    ]);
  });

  it('ignore les profils disparus mais conserve les erreurs temporaires', async () => {
    const character = { region: 'eu', realm: 'realm', name: 'Éléa' } as const;
    const profile = { regionId: 2, realmId: 1, profileId: 'player' };
    mocks.blizzard.mockImplementation(async () => json({}, 404));
    expect(await fetchCharacterUnlocks(character)).toEqual([]);
    expect(await fetchSc2Unlocks(profile)).toEqual([]);
    mocks.blizzard.mockImplementation(async () => json({}, 503));
    await expect(fetchCharacterUnlocks(character)).rejects.toThrow('503');
    await expect(fetchSc2Unlocks(profile)).rejects.toThrow('503');
  });

  it('refuse une réponse sans liste de profils StarCraft II', async () => {
    mocks.blizzard.mockResolvedValue(json({}));
    await expect(fetchSc2Profiles('player')).rejects.toThrow('indisponible');
  });
});
