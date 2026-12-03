import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import { checkLiveGames } from './sync/live';
import { onSync } from './sync/events';
import { PREFIX, setupIntegration } from './test-helpers';

const mocks = vi.hoisted(() => ({ summaries: vi.fn(), live: vi.fn() }));
vi.mock('./providers/steam', async (original) => ({
  ...(await original<typeof import('./providers/steam')>()),
  fetchSteamSummaries: mocks.summaries,
}));
vi.mock('./sync/live-game', () => ({ runLiveGame: mocks.live }));
vi.mock('./sync/steam-catchup', () => ({
  importUnknown: vi.fn(),
  catchUp: vi.fn(async () => {}),
  clearRequestedGames: vi.fn(),
  pruneRequestedGames: vi.fn(),
}));
vi.mock('./sync/steam-audit', () => ({ recheckBlockedSteam: vi.fn(async () => {}) }));

setupIntegration();
const stops: (() => void)[] = [];
beforeEach(() => {
  vi.resetAllMocks();
  mocks.live.mockResolvedValue(0);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-03T12:00:00Z'));
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.useRealTimers();
});

async function player(present = true) {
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
  if (present) stops.push(onSync(user.id, () => {}));
  return {
    id: user.id,
    steamId: user.accounts[0]!.providerUserId,
    accountId: user.accounts[0]!.id,
  };
}

describe('présence Steam et réponses partielles', () => {
  it('ne date une vérification que pour les comptes ayant réellement répondu', async () => {
    const first = await player(),
      missing = await player();
    mocks.summaries.mockResolvedValue(new Map([[first.steamId, {}]]));
    await checkLiveGames();
    expect(
      (await db.linkedAccount.findUniqueOrThrow({ where: { id: first.accountId } })).liveCheckedAt,
    ).toEqual(new Date());
    expect(
      (await db.linkedAccount.findUniqueOrThrow({ where: { id: missing.accountId } }))
        .liveCheckedAt,
    ).toBeNull();
  });

  it('attend une fermeture confirmée après une absence de réponse, puis relit le jeu une seule fois', async () => {
    const user = await player();
    mocks.summaries.mockResolvedValue(new Map([[user.steamId, { gameId: '42' }]]));
    await checkLiveGames();
    expect(mocks.live).toHaveBeenCalledExactlyOnceWith(user.id, user.steamId, '42');
    mocks.summaries.mockResolvedValue(new Map());
    for (let i = 0; i < 2; i++) {
      vi.setSystemTime(Date.now() + 10_000);
      await checkLiveGames();
    }
    expect(mocks.live).toHaveBeenCalledOnce();
    mocks.summaries.mockResolvedValue(new Map([[user.steamId, {}]]));
    await checkLiveGames();
    expect(mocks.live).toHaveBeenCalledTimes(2);
    await checkLiveGames();
    expect(mocks.live).toHaveBeenCalledTimes(2);
  });

  it('respecte le quota des joueurs absents et garde la dernière lecture de fermeture après une panne', async () => {
    const user = await player(false);
    mocks.summaries.mockResolvedValue(new Map([[user.steamId, { gameId: '42' }]]));
    await checkLiveGames();
    vi.setSystemTime(Date.now() + 60_000);
    await checkLiveGames();
    expect(mocks.live).toHaveBeenCalledOnce();
    vi.setSystemTime(Date.now() + 5 * 60_000);
    await checkLiveGames();
    expect(mocks.live).toHaveBeenCalledTimes(2);
    mocks.summaries.mockResolvedValue(new Map());
    await checkLiveGames();
    expect(mocks.live).toHaveBeenCalledTimes(2);
    mocks.summaries.mockResolvedValue(new Map([[user.steamId, {}]]));
    await checkLiveGames();
    await checkLiveGames();
    expect(mocks.live).toHaveBeenCalledTimes(3);
  });
});
