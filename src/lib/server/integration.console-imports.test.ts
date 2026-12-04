import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import { decrypt, encrypt } from './crypto';
import { XboxAuthError } from './providers/xbox';
import { syncPsn } from './sync/psn';
import { syncXbox } from './sync/xbox';
import { syncPsnPlaytime } from './sync/psn-playtime';
import { syncXboxPlaytime } from './sync/xbox-playtime';
import { connect } from './sync/xbox-session';
import { PREFIX, setupIntegration } from './test-helpers';

const mocks = vi.hoisted(() => ({
  titles: vi.fn(),
  trophies: vi.fn(),
  earned: vi.fn(),
  groups: vi.fn(),
  played: vi.fn(),
  matching: vi.fn(),
  fetch: vi.fn(),
  refresh: vi.fn(),
  open: vi.fn(),
}));
vi.mock('psn-api', async (original) => ({
  ...(await original<typeof import('psn-api')>()),
  getUserTitles: mocks.titles,
  getTitleTrophies: mocks.trophies,
  getUserTrophiesEarnedForTitle: mocks.earned,
  getTitleTrophyGroups: mocks.groups,
  getUserPlayedGames: mocks.played,
  getUserTrophiesForSpecificTitle: mocks.matching,
}));
vi.mock('./providers/psn', async (original) => ({
  ...(await original<typeof import('./providers/psn')>()),
  psnAuthorization: async () => ({ accessToken: 'test-token' }),
}));
vi.mock('./providers/xbox', async (original) => ({
  ...(await original<typeof import('./providers/xbox')>()),
  refreshMicrosoftTokens: mocks.refresh,
  openXboxSession: mocks.open,
}));
vi.mock('./sync/errors', async (original) => ({
  ...(await original<typeof import('./sync/errors')>()),
  fetchRetry: mocks.fetch,
}));
setupIntegration();
beforeEach(() => {
  vi.resetAllMocks();
  mocks.played.mockResolvedValue({ titles: [], totalItemCount: 0 });
  mocks.matching.mockResolvedValue({ titles: [] });
  mocks.refresh.mockResolvedValue({
    accessToken: 'new-access',
    refreshToken: 'new-refresh',
    expiresAt: new Date('2027-01-01'),
  });
  mocks.open.mockResolvedValue({ authorization: 'test-auth', xuid: 'test-xuid', gamertag: 'Test' });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const unique = () => `${PREFIX}-${Math.random()}`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
async function user(provider: 'PSN' | 'XBOX') {
  const player = await db.user.create({
    data: {
      handle: unique(),
      displayName: PREFIX,
      accounts: {
        create: {
          provider,
          providerUserId: unique(),
          displayName: PREFIX,
          ...(provider === 'XBOX' && { refreshTokenEnc: encrypt('old-refresh') }),
        },
      },
    },
    include: { accounts: true },
  });
  return { player, account: player.accounts[0]! };
}
const options = (player: { id: string }, account: Parameters<typeof syncPsn>[0]['account']) => ({
  userId: player.id,
  account,
  report: vi.fn(),
  onUnlocked: vi.fn(),
});
function psnTitle(id: string) {
  return {
    npCommunicationId: id,
    npServiceName: 'trophy2',
    trophyTitleName: `${PREFIX} PSN`,
    trophyTitlePlatform: 'PS5',
    trophyTitleIconUrl: 'https://test/psn',
    hasTrophyGroups: true,
    earnedTrophies: { bronze: 1, silver: 0, gold: 0, platinum: 0 },
    lastUpdatedDateTime: '2026-01-01T12:00:00Z',
  };
}

describe('imports PSN et Xbox', () => {
  it('importe les groupes PSN et ne recompte pas les trophées lors de la reprise', async () => {
    const { player, account } = await user('PSN'),
      title = psnTitle(unique());
    mocks.titles.mockResolvedValue({ trophyTitles: [title] });
    mocks.trophies.mockResolvedValue({
      hasTrophyGroups: true,
      trophies: [
        {
          trophyId: 0,
          trophyName: 'A',
          trophyType: 'bronze',
          trophyHidden: false,
          trophyGroupId: 'default',
        },
      ],
    });
    mocks.earned.mockResolvedValue({
      trophies: [
        {
          trophyId: 0,
          earned: true,
          earnedDateTime: '2026-01-01T12:00:00Z',
          trophyEarnedRate: '12.5',
        },
      ],
    });
    mocks.groups.mockResolvedValue({
      trophyGroups: [{ trophyGroupId: 'default', trophyGroupName: 'Jeu de base' }],
    });
    const context = options(player, account);
    expect(await syncPsn(context)).toEqual({ games: 1, achievements: 1 });
    expect(await syncPsn(context)).toEqual({ games: 1, achievements: 0 });
    expect(mocks.trophies).toHaveBeenCalledOnce();
    expect(context.onUnlocked).toHaveBeenCalledOnce();
    expect(await db.userAchievement.count({ where: { userId: player.id } })).toBe(1);
    const achievement = await db.achievement.findFirstOrThrow({
      where: { game: { platformGameId: title.npCommunicationId } },
    });
    expect(achievement).toMatchObject({
      groupId: 'default',
      groupName: 'Jeu de base',
      globalRarity: 12.5,
    });
    expect(mocks.trophies.mock.calls[0]![3].headerOverrides).toEqual({
      'Accept-Language': 'fr-FR',
    });
  });

  it('refuse les trophées PSN privés avant d’enregistrer un catalogue', async () => {
    const { player, account } = await user('PSN'),
      title = psnTitle(unique());
    mocks.titles.mockResolvedValue({ trophyTitles: [title] });
    mocks.trophies.mockResolvedValue({ error: { code: 2240526 } });
    mocks.earned.mockResolvedValue({ trophies: [] });
    await expect(syncPsn(options(player, account))).rejects.toMatchObject({
      message: 'sync_psn_private',
    });
    expect(
      await db.achievement.count({ where: { game: { platformGameId: title.npCommunicationId } } }),
    ).toBe(0);
    expect(await db.userGame.count({ where: { userId: player.id } })).toBe(0);
  });

  it('importe un jeu Xbox 360 avec ses succès et ne les recompte pas ensuite', async () => {
    const { player, account } = await user('XBOX'),
      titleId = unique();
    mocks.fetch.mockImplementation(async (url: string | URL, init: RequestInit) => {
      if (String(url).includes('titlehub'))
        return json({
          titles: [
            {
              titleId,
              name: `${PREFIX} Xbox`,
              devices: ['Xbox360'],
              achievement: { currentAchievements: 1, totalAchievements: 1 },
              titleHistory: { lastTimePlayed: '2026-01-01T12:00:00Z' },
            },
          ],
        });
      if (String(url).includes('userstats'))
        return json({
          statlistscollection: [
            { stats: [{ titleid: titleId, name: 'MinutesPlayed', value: '60' }] },
          ],
        });
      if ((init.headers as Record<string, string>)['x-xbl-contract-version'] === '2')
        return json({ achievements: [] });
      return json({
        achievements: String(url).includes('titleachievements')
          ? [{ id: 1, name: 'A', gamerscore: 10 }]
          : [{ id: 1, timeUnlocked: '2026-01-01T12:00:00Z' }],
      });
    });
    const context = options(player, account);
    expect(await syncXbox(context)).toEqual({ games: 1, achievements: 1 });
    expect(await syncXbox(context)).toEqual({ games: 1, achievements: 0 });
    expect(context.onUnlocked).toHaveBeenCalledOnce();
    expect(await db.userGame.findFirstOrThrow({ where: { userId: player.id } })).toMatchObject({
      unlockedCount: 1,
      completion: 100,
      playtimeMinutes: 60,
    });
  });

  it('ajoute les taux Xbox lus au contrat 4 et ne les efface pas à la relecture', async () => {
    const { player, account } = await user('XBOX'),
      titleId = unique();
    let unlocked = 1;
    mocks.fetch.mockImplementation(async (url: string | URL, init: RequestInit) => {
      const version = (init.headers as Record<string, string>)['x-xbl-contract-version'];
      if (String(url).includes('titlehub'))
        return json({
          titles: [
            {
              titleId,
              name: `${PREFIX} Xbox One`,
              devices: ['XboxSeries'],
              achievement: { currentAchievements: unlocked, totalAchievements: 2 },
            },
          ],
        });
      if (String(url).includes('userstats')) return json({ statlistscollection: [] });
      if (version === '4')
        return json({
          achievements: [
            { id: 'A', rarity: { currentPercentage: 3 } },
            { id: 'B', rarity: { currentPercentage: 40 } },
          ],
        });
      const icon = { mediaAssets: [{ url: 'https://test/icon' }] };
      return json({
        achievements: [
          { id: 'A', name: 'A', progressState: 'Achieved', ...icon },
          { id: 'B', name: 'B', progressState: unlocked > 1 ? 'Achieved' : 'NotStarted', ...icon },
        ],
      });
    });
    const rarities = () =>
      db.achievement
        .findMany({
          where: { game: { platformGameId: titleId } },
          orderBy: { platformAchievementId: 'asc' },
          select: { globalRarity: true },
        })
        .then((rows) => rows.map((row) => row.globalRarity));
    const readsAt4 = () =>
      mocks.fetch.mock.calls.filter(
        ([, init]) => (init.headers as Record<string, string>)['x-xbl-contract-version'] === '4',
      ).length;

    expect(await syncXbox(options(player, account))).toEqual({ games: 1, achievements: 1 });
    expect(await rarities()).toEqual([3, 40]);
    // Un nouveau succès le même jour : le jeu est relu au contrat 2, sans taux, et garde ceux
    // déjà connus au lieu de les effacer ; le contrat 4 n'est pas redemandé.
    unlocked = 2;
    expect(await syncXbox(options(player, account))).toEqual({ games: 1, achievements: 1 });
    expect(await rarities()).toEqual([3, 40]);
    expect(readsAt4()).toBe(1);
  });

  it('rattrape les taux d’un jeu Xbox déjà importé sans le relire', async () => {
    const { player, account } = await user('XBOX'),
      titleId = unique();
    const game = await db.game.create({
      data: {
        platform: 'XBOX',
        platformGameId: titleId,
        slug: unique(),
        name: `${PREFIX} Xbox One`,
        totalAchievements: 1,
        achievements: {
          create: { platformAchievementId: 'A', name: 'A', iconUrl: 'https://test/icon' },
        },
      },
    });
    await db.userGame.create({
      data: {
        userId: player.id,
        gameId: game.id,
        unlockedCount: 1,
        totalCount: 1,
        completion: 100,
      },
    });
    mocks.fetch.mockImplementation(async (url: string | URL, init: RequestInit) => {
      if (String(url).includes('titlehub'))
        return json({
          titles: [
            {
              titleId,
              name: game.name,
              devices: ['XboxSeries'],
              achievement: { currentAchievements: 1, totalAchievements: 1 },
            },
          ],
        });
      if (String(url).includes('userstats')) return json({ statlistscollection: [] });
      if ((init.headers as Record<string, string>)['x-xbl-contract-version'] === '4')
        return json({ achievements: [{ id: 'A', rarity: { currentPercentage: 0.8 } }] });
      throw new Error(`appel inattendu : ${String(url)}`);
    });
    expect(await syncXbox(options(player, account))).toEqual({ games: 1, achievements: 0 });
    expect(
      (await db.achievement.findFirstOrThrow({ where: { gameId: game.id } })).globalRarity,
    ).toBe(0.8);
  });

  it.each(['unavailable', 'empty'])(
    'conserve le catalogue Xbox de tous les joueurs quand la lecture est %s',
    async (mode) => {
      const { player, account } = await user('XBOX'),
        other = await user('XBOX'),
        titleId = unique();
      const game = await db.game.create({
        data: {
          platform: 'XBOX',
          platformGameId: titleId,
          slug: unique(),
          name: `${PREFIX} Xbox`,
          totalAchievements: 1,
          achievements: { create: { platformAchievementId: '1', name: 'Existing' } },
        },
        include: { achievements: true },
      });
      await db.userGame.createMany({
        data: [player, other.player].map(({ id: userId }) => ({
          userId,
          gameId: game.id,
          unlockedCount: 1,
          totalCount: 1,
          completion: 100,
        })),
      });
      await db.userAchievement.createMany({
        data: [player, other.player].map(({ id: userId }) => ({
          userId,
          achievementId: game.achievements[0]!.id,
          unlockedAt: new Date('2026-01-01'),
        })),
      });
      mocks.fetch.mockImplementation(async (url: string | URL, init: RequestInit) => {
        if (String(url).includes('titlehub'))
          return json({
            titles: [
              {
                titleId,
                name: game.name,
                achievement: { currentAchievements: 2, totalAchievements: 2 },
              },
            ],
          });
        if ((init.headers as Record<string, string>)['x-xbl-contract-version'] === '2')
          return json({ achievements: [] });
        return mode === 'empty' ? json({ achievements: [] }) : json({}, 503);
      });
      await expect(syncXbox(options(player, account))).rejects.toThrow('Aucun jeu Xbox');
      expect(await db.achievement.count({ where: { gameId: game.id } })).toBe(1);
      expect(await db.userAchievement.count({ where: { achievement: { gameId: game.id } } })).toBe(
        2,
      );
      expect(
        (await db.userGame.findFirstOrThrow({ where: { userId: player.id } })).completion,
      ).toBe(100);
    },
  );
});

describe('temps de jeu et derniers lancements', () => {
  async function psnGame(userId: string) {
    return db.game.create({
      data: {
        platform: 'PSN',
        platformGameId: unique(),
        slug: unique(),
        name: `${PREFIX} Temps PSN`,
        players: {
          create: {
            userId,
            playtimeMinutes: 100,
            ps4PlaytimeMinutes: 60,
            ps5PlaytimeMinutes: 40,
            lastPlayedAt: new Date('2026-01-01'),
          },
        },
      },
    });
  }
  it('refuse une liste de temps de jeu PSN bloquée sur une page sans écrire de mesures partielles', async () => {
    const { player, account } = await user('PSN'),
      game = await psnGame(player.id);
    mocks.played.mockResolvedValue({
      titles: [
        { titleId: 'CUSA001', playDuration: 'PT1M', lastPlayedDateTime: '2026-01-03T12:00:00Z' },
      ],
      totalItemCount: 2,
      nextOffset: 0,
    });
    await expect(
      syncPsnPlaytime(player.id, account.providerUserId, [
        { npCommunicationId: game.platformGameId },
      ] as never),
    ).rejects.toThrow('sans progression');
    expect(await db.userGame.findFirstOrThrow({ where: { userId: player.id } })).toMatchObject({
      playtimeMinutes: 100,
      lastPlayedAt: new Date('2026-01-01'),
    });
  });
  it('enregistre un lancement PSN sans durée sans effacer le temps connu', async () => {
    const { player, account } = await user('PSN'),
      game = await psnGame(player.id);
    mocks.played.mockResolvedValue({
      titles: [
        { titleId: 'PPSA001', playDuration: '', lastPlayedDateTime: '2026-01-03T12:00:00Z' },
      ],
      totalItemCount: 1,
    });
    mocks.matching.mockResolvedValue({
      titles: [
        { npTitleId: 'PPSA001', trophyTitles: [{ npCommunicationId: game.platformGameId }] },
      ],
    });
    await syncPsnPlaytime(player.id, account.providerUserId, [
      { npCommunicationId: game.platformGameId },
    ] as never);
    expect(await db.userGame.findFirstOrThrow({ where: { userId: player.id } })).toMatchObject({
      playtimeMinutes: 100,
      lastPlayedAt: new Date('2026-01-03T12:00:00Z'),
    });
  });
  it('conserve la durée PS5 manquante quand Sony donne seulement une durée PS4', async () => {
    const { player, account } = await user('PSN'),
      game = await psnGame(player.id);
    mocks.played.mockResolvedValue({
      titles: [
        { titleId: 'CUSA001', playDuration: 'PT2H', lastPlayedDateTime: '2026-01-02T12:00:00Z' },
        { titleId: 'PPSA001', playDuration: '', lastPlayedDateTime: '2026-01-03T12:00:00Z' },
      ],
      totalItemCount: 2,
    });
    mocks.matching.mockResolvedValue({
      titles: ['CUSA001', 'PPSA001'].map((npTitleId) => ({
        npTitleId,
        trophyTitles: [{ npCommunicationId: game.platformGameId }],
      })),
    });
    await syncPsnPlaytime(player.id, account.providerUserId, [
      { npCommunicationId: game.platformGameId },
    ] as never);
    expect(await db.userGame.findFirstOrThrow({ where: { userId: player.id } })).toMatchObject({
      playtimeMinutes: 160,
      ps4PlaytimeMinutes: 120,
      ps5PlaytimeMinutes: 40,
      lastPlayedAt: new Date('2026-01-03T12:00:00Z'),
    });
  });
  it('ignore une correspondance PSN ambiguë entre plusieurs listes de trophées', async () => {
    const { player, account } = await user('PSN'),
      first = await psnGame(player.id),
      second = await psnGame(player.id);
    mocks.played.mockResolvedValue({
      titles: [
        { titleId: 'CUSA001', playDuration: 'PT2H', lastPlayedDateTime: '2026-01-03T12:00:00Z' },
      ],
      totalItemCount: 1,
    });
    mocks.matching.mockResolvedValue({
      titles: [
        {
          npTitleId: 'CUSA001',
          trophyTitles: [first, second].map((game) => ({ npCommunicationId: game.platformGameId })),
        },
      ],
    });
    await syncPsnPlaytime(
      player.id,
      account.providerUserId,
      [first, second].map((game) => ({ npCommunicationId: game.platformGameId })) as never,
    );
    for (const row of await db.userGame.findMany({ where: { userId: player.id } }))
      expect(row).toMatchObject({ playtimeMinutes: 100, lastPlayedAt: new Date('2026-01-01') });
  });
  it('ne remet pas à zéro les temps absents d’une réponse partielle Xbox', async () => {
    const { player } = await user('XBOX');
    const games = [];
    for (let i = 0; i < 2; i++)
      games.push(
        await db.game.create({
          data: {
            platform: 'XBOX',
            platformGameId: unique(),
            slug: unique(),
            name: `${PREFIX} Temps Xbox`,
            players: { create: { userId: player.id, playtimeMinutes: 100 } },
          },
        }),
      );
    mocks.fetch.mockResolvedValue(
      json({
        statlistscollection: [
          { stats: [{ titleid: games[0]!.platformGameId, name: 'MinutesPlayed', value: '120' }] },
        ],
      }),
    );
    await syncXboxPlaytime(
      player.id,
      { authorization: 'test', xuid: 'own', gamertag: 'Test' },
      games.map((game) => ({ titleId: game.platformGameId, name: game.name })),
    );
    expect(
      (
        await db.userGame.findUniqueOrThrow({
          where: { userId_gameId: { userId: player.id, gameId: games[0]!.id } },
        })
      ).playtimeMinutes,
    ).toBe(120);
    expect(
      (
        await db.userGame.findUniqueOrThrow({
          where: { userId_gameId: { userId: player.id, gameId: games[1]!.id } },
        })
      ).playtimeMinutes,
    ).toBe(100);
  });
});

describe('session Xbox et rotation des jetons', () => {
  it('conserve les nouveaux jetons chiffrés avant d’ouvrir la session Xbox', async () => {
    const { account } = await user('XBOX');
    await connect(account);
    expect(mocks.refresh).toHaveBeenCalledWith('old-refresh');
    const saved = await db.linkedAccount.findUniqueOrThrow({ where: { id: account.id } });
    expect(decrypt(saved.accessTokenEnc!)).toBe('new-access');
    expect(decrypt(saved.refreshTokenEnc!)).toBe('new-refresh');
    expect(saved.refreshTokenEnc).not.toContain('new-refresh');
  });
  it('ne demande pas de reconnexion pour une panne temporaire', async () => {
    const { account } = await user('XBOX');
    mocks.refresh.mockRejectedValueOnce(new Error('temporary outage'));
    await expect(connect(account)).rejects.toMatchObject({
      message: 'temporary outage',
      name: 'Error',
    });
    expect(
      (await db.linkedAccount.findUniqueOrThrow({ where: { id: account.id } })).refreshTokenEnc,
    ).toBe(account.refreshTokenEnc);
  });
  it('distingue une autorisation révoquée d’un compte sans jeton', async () => {
    const { account } = await user('XBOX');
    mocks.refresh.mockRejectedValueOnce(new XboxAuthError('revoked'));
    await expect(connect(account)).rejects.toMatchObject({
      message: 'sync_xbox_expired',
      needsRelink: true,
    });
    mocks.refresh.mockClear();
    await expect(connect({ ...account, refreshTokenEnc: null })).rejects.toMatchObject({
      message: 'sync_xbox_relink',
      needsRelink: true,
    });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
