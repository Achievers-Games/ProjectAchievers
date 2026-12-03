import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import { PREFIX, setupIntegration } from './test-helpers';
import { syncRetro } from './sync/retro';
import { syncBlizzard } from './sync/blizzard';
import { refreshSc2Catalog, refreshWowCatalog } from './sync/blizzard-catalog';
import { saveAchievements, saveProgress, upsertGame } from './sync/store';
import { SC2_IMAGE, WOW_IMAGE } from './sync/blizzard-data';

const mocks = vi.hoisted(() => ({
  games: vi.fn(),
  game: vi.fn(),
  wow: vi.fn(),
  sc2: vi.fn(),
  profiles: vi.fn(),
  character: vi.fn(),
  earned: vi.fn(),
}));
vi.mock('./sync/retro-reader', () => ({ fetchGames: mocks.games, fetchGame: mocks.game }));
vi.mock('./sync/blizzard-reader', () => ({
  fetchWowCatalog: mocks.wow,
  fetchSc2Catalog: mocks.sc2,
  fetchSc2Profiles: mocks.profiles,
  fetchCharacterUnlocks: mocks.character,
  fetchSc2Unlocks: mocks.earned,
  fetchWowDetail: vi.fn(),
}));
vi.mock('./workload', async (original) => ({
  ...(await original<typeof import('./workload')>()),
  backgroundWork: async () => {},
}));

// Ces catalogues ont des identifiants fixes : nettoyage limité aux deux jeux de ce test.
const cleanBlizzard = () =>
  db.game.deleteMany({ where: { platform: 'BLIZZARD', platformGameId: { in: ['wow', 'sc2'] } } });
afterAll(cleanBlizzard);
setupIntegration();
beforeEach(async () => {
  await cleanBlizzard();
  vi.resetAllMocks();
  mocks.profiles.mockResolvedValue([]);
  mocks.earned.mockResolvedValue([]);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());
const unique = () => `${PREFIX}-${Math.random()}`;
async function context(provider: 'RETRO' | 'BLIZZARD') {
  const player = await db.user.create({
    data: {
      handle: unique(),
      displayName: PREFIX,
      accounts: { create: { provider, providerUserId: unique(), displayName: PREFIX } },
    },
    include: { accounts: true },
  });
  return { userId: player.id, account: player.accounts[0]!, report: vi.fn(), onUnlocked: vi.fn() };
}
const achievement = (id: string) => ({
  platformAchievementId: id,
  name: id,
  description: '',
  hidden: false,
  trophyType: 'ACHIEVEMENT' as const,
});
async function blizzardGame(id: 'wow' | 'sc2', ids = ['1']) {
  const image = id === 'wow' ? WOW_IMAGE : SC2_IMAGE;
  const game = await upsertGame({
    platform: 'BLIZZARD',
    platformGameId: id,
    name: id === 'wow' ? 'World of Warcraft' : 'StarCraft II',
    coverUrl: image,
    headerUrl: image,
  });
  await saveAchievements(game.id, ids.map(achievement));
  return game;
}
const sc2Entry = (id: string) => ({
  id,
  title: 'Mission accomplie',
  description: 'Complete a mission.',
  points: 10,
});

describe('import RetroAchievements', () => {
  it('refuse un catalogue tronqué avant de modifier les acquis', async () => {
    const ctx = await context('RETRO');
    const summary = {
      GameID: Math.floor(Math.random() * 1_000_000),
      Title: unique(),
      MaxPossible: 2,
      NumAwardedHardcore: 2,
    };
    const first = { ID: 1, Title: 'Premier', DateEarnedHardcore: '2026-01-01 12:00:00' };
    mocks.games.mockResolvedValue([summary]);
    mocks.game.mockResolvedValue({ Achievements: { 1: first, 2: { ...first, ID: 2 } } });
    expect(await syncRetro(ctx)).toEqual({ games: 1, achievements: 2 });
    summary.NumAwardedHardcore = 1;
    mocks.game.mockResolvedValue({ Achievements: { 1: first } });
    await expect(syncRetro(ctx)).rejects.toThrow('Aucun jeu RetroAchievements');
    expect(await db.userAchievement.count({ where: { userId: ctx.userId } })).toBe(2);
    expect(await db.userGame.findFirstOrThrow({ where: { userId: ctx.userId } })).toMatchObject({
      unlockedCount: 2,
      totalCount: 2,
    });
  });

  it('relit un catalogue agrandi sans nouveau déblocage et reste idempotent', async () => {
    const ctx = await context('RETRO');
    const id = Math.floor(Math.random() * 1_000_000);
    const summary = { GameID: id, Title: unique(), MaxPossible: 1, NumAwardedHardcore: 1 };
    const first = { ID: 1, Title: 'Premier', DateEarnedHardcore: '2026-01-01 12:00:00' };
    mocks.games.mockResolvedValue([
      summary,
      { ...summary, GameID: id + 1, ConsoleID: 100 },
      { ...summary, GameID: id + 2, ConsoleID: 101 },
    ]);
    mocks.game.mockResolvedValue({ Achievements: { 1: first } });
    expect(await syncRetro(ctx)).toEqual({ games: 1, achievements: 1 });
    expect(await syncRetro(ctx)).toEqual({ games: 1, achievements: 0 });
    expect(mocks.game).toHaveBeenCalledOnce();
    summary.MaxPossible = 2;
    mocks.game.mockResolvedValue({ Achievements: { 1: first, 2: { ID: 2, Title: 'Second' } } });
    expect(await syncRetro(ctx)).toEqual({ games: 1, achievements: 0 });
    expect(mocks.game).toHaveBeenCalledTimes(2);
    expect(ctx.onUnlocked).toHaveBeenCalledOnce();
    expect(await db.userGame.findFirstOrThrow({ where: { userId: ctx.userId } })).toMatchObject({
      unlockedCount: 1,
      totalCount: 2,
    });
    expect(await db.userAchievement.count({ where: { userId: ctx.userId } })).toBe(1);
  });
});

describe('catalogues Blizzard', () => {
  it.each(['vide', 'traduction manquante'])(
    'préserve les succès acquis devant un catalogue SC2 %s',
    async (kind) => {
      const ctx = await context('BLIZZARD'),
        game = await blizzardGame('sc2');
      await saveProgress(ctx.userId, game.id, [
        { platformAchievementId: '1', unlockedAt: new Date('2026-01-01') },
      ]);
      await db.game.update({ where: { id: game.id }, data: { schemaSyncedAt: null } });
      mocks.sc2.mockImplementation(async (locale: string) =>
        locale === 'en_GB' && kind !== 'vide' ? [sc2Entry('2')] : [],
      );
      await expect(refreshSc2Catalog()).rejects.toThrow('incomplet');
      expect(await db.achievement.count({ where: { gameId: game.id } })).toBe(1);
      expect(await db.userAchievement.count({ where: { userId: ctx.userId } })).toBe(1);
      expect(
        (await db.game.findUniqueOrThrow({ where: { id: game.id } })).schemaSyncedAt,
      ).toBeNull();
    },
  );

  it('retire les entrées internes seulement après validation des deux langues', async () => {
    const game = await blizzardGame('sc2', ['1', 'internal']);
    await db.game.update({ where: { id: game.id }, data: { schemaSyncedAt: null } });
    mocks.sc2.mockResolvedValue([
      sc2Entry('1'),
      { id: 'internal', title: 'Criteria 1', points: 0 },
    ]);
    await refreshSc2Catalog();
    expect(
      await db.achievement.findMany({
        where: { gameId: game.id },
        select: { platformAchievementId: true },
      }),
    ).toEqual([{ platformAchievementId: '1' }]);
  });

  it('refuse un catalogue WoW vide et compte les fiches réellement conservées', async () => {
    const game = await blizzardGame('wow');
    await db.game.update({ where: { id: game.id }, data: { schemaSyncedAt: null } });
    mocks.wow.mockResolvedValue(new Map());
    await expect(refreshWowCatalog()).rejects.toThrow('indisponible');
    expect((await db.game.findUniqueOrThrow({ where: { id: game.id } })).schemaSyncedAt).toBeNull();
    mocks.wow.mockResolvedValue(new Map([[2, 'Deuxième']]));
    await refreshWowCatalog();
    expect(await db.game.findUniqueOrThrow({ where: { id: game.id } })).toMatchObject({
      totalAchievements: 2,
    });
  });
});

describe('import Blizzard', () => {
  it('compte seulement les jeux présents et ne masque pas un échec derrière un jeu absent', async () => {
    const ctx = await context('BLIZZARD');
    expect(await syncBlizzard(ctx)).toEqual({ games: 0, achievements: 0 });
    mocks.profiles.mockResolvedValue([{ regionId: 2, realmId: 1, profileId: 'player' }]);
    mocks.sc2.mockRejectedValue(new Error('API indisponible'));
    await expect(syncBlizzard(ctx)).rejects.toThrow('Aucun jeu Battle.net');
    mocks.sc2.mockResolvedValue([sc2Entry('1')]);
    mocks.earned.mockResolvedValue([
      { platformAchievementId: '1', unlockedAt: new Date('2026-01-01') },
    ]);
    expect(await syncBlizzard(ctx)).toEqual({ games: 1, achievements: 1 });
    expect(await syncBlizzard(ctx)).toEqual({ games: 1, achievements: 0 });
    expect(ctx.onUnlocked).toHaveBeenCalledOnce();
  });

  it('fusionne les personnages WoW à la première date et conserve les acquis absents d’une lecture partielle', async () => {
    const ctx = await context('BLIZZARD'),
      game = await blizzardGame('wow', ['1', '2']);
    ctx.account.characters = [
      { region: 'eu', realm: 'realm', name: 'First' },
      { region: 'eu', realm: 'realm', name: 'Second' },
    ];
    const earliest = new Date('2026-01-01');
    mocks.character
      .mockResolvedValueOnce([{ platformAchievementId: '1', unlockedAt: new Date('2026-02-01') }])
      .mockResolvedValueOnce([
        { platformAchievementId: '1', unlockedAt: earliest },
        { platformAchievementId: '2', unlockedAt: earliest },
      ]);
    expect(await syncBlizzard(ctx)).toEqual({ games: 1, achievements: 2 });
    expect(
      await db.userAchievement.findMany({
        where: { userId: ctx.userId },
        select: { unlockedAt: true },
      }),
    ).toEqual([{ unlockedAt: earliest }, { unlockedAt: earliest }]);
    mocks.character.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('API indisponible'));
    expect(await syncBlizzard(ctx)).toEqual({ games: 1, achievements: 0 });
    expect(
      await db.userAchievement.count({
        where: { userId: ctx.userId, achievement: { gameId: game.id } },
      }),
    ).toBe(2);
  });
});
