import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Provider } from '#prisma';
import { db } from './db';
import { runSync } from './sync/runner';
import { SyncError } from './sync/errors';
import { onSync, type SyncEvent } from './sync/events';
import { PREFIX, setupIntegration } from './test-helpers';

const mocks = vi.hoisted(() => ({
  steam: vi.fn(),
  psn: vi.fn(),
  cards: vi.fn(),
  snapshot: vi.fn(),
  unlock: vi.fn(),
  review: vi.fn(),
  recent: vi.fn(),
  starter: vi.fn(),
  daily: vi.fn(),
  after: vi.fn(),
  error: vi.fn(),
}));
vi.mock('./sync/registry', () => ({ SYNCERS: { STEAM: mocks.steam, PSN: mocks.psn } }));
vi.mock('./sync/announcements', async (original) => ({
  ...(await original<typeof import('./sync/announcements')>()),
  rareCards: mocks.snapshot,
  announceCards: mocks.cards,
  announceUnlock: mocks.unlock,
  reviewSiteAchievements: mocks.review,
}));
vi.mock('./sync/store', async (original) => ({
  ...(await original<typeof import('./sync/store')>()),
  recentUnlocks: mocks.recent,
}));
vi.mock('./shards', async (original) => ({
  ...(await original<typeof import('./shards')>()),
  grantStarter: mocks.starter,
}));
vi.mock('./sync/steam-catchup', () => ({ steamDailyPass: mocks.daily }));
vi.mock('./sync/steam-privacy', () => ({ afterSteamSync: mocks.after }));
vi.mock('./workload', () => ({
  backgroundWork: async (
    _name: string,
    task: (yieldSlot: () => Promise<void>) => Promise<unknown>,
  ) => task(async () => {}),
}));
vi.mock('#lib/logger', () => ({
  logger: () => ({ error: mocks.error, info: vi.fn(), debug: vi.fn(), warn: vi.fn() }),
}));

setupIntegration();
const stops: (() => void)[] = [];
beforeEach(() => {
  vi.resetAllMocks();
  mocks.steam.mockResolvedValue({ games: 2, achievements: 3 });
  mocks.psn.mockResolvedValue({ games: 2, achievements: 3 });
  mocks.snapshot.mockImplementation(async () => new Map());
  mocks.cards.mockResolvedValue([]);
  mocks.review.mockResolvedValue([]);
  mocks.recent.mockResolvedValue([]);
  mocks.starter.mockResolvedValue(undefined);
  mocks.daily.mockResolvedValue(undefined);
  mocks.after.mockResolvedValue(undefined);
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.restoreAllMocks();
});

async function player(provider: Provider = 'PSN', imported = false) {
  const user = await db.user.create({
    data: {
      handle: `${PREFIX}-${Math.random()}`,
      displayName: PREFIX,
      accounts: {
        create: {
          provider,
          providerUserId: `${PREFIX}-${Math.random()}`,
          displayName: PREFIX,
          lastSyncedAt: imported ? new Date() : null,
        },
      },
    },
  });
  const events: SyncEvent[] = [];
  stops.push(onSync(user.id, (event) => events.push(event)));
  return { id: user.id, events };
}
const account = (userId: string) => db.linkedAccount.findFirstOrThrow({ where: { userId } });
const run = (userId: string) =>
  db.syncRun.findFirstOrThrow({ where: { userId }, orderBy: { startedAt: 'desc' } });

describe('exécution des synchronisations', () => {
  it('date le premier import à l’heure des déblocages avant de le marquer terminé', async () => {
    const user = await player();
    const game = await db.game.create({
      data: {
        platform: 'PSN',
        platformGameId: `${PREFIX}-${Math.random()}`,
        slug: `${PREFIX}-${Math.random()}`,
        name: PREFIX,
        achievements: { create: { name: 'Old achievement', platformAchievementId: 'old' } },
      },
      include: { achievements: true },
    });
    const unlockedAt = new Date('2020-01-01T12:00:00Z');
    mocks.psn.mockImplementationOnce(async () => {
      await db.userAchievement.create({
        data: { userId: user.id, achievementId: game.achievements[0]!.id, unlockedAt },
      });
      return { games: 1, achievements: 1 };
    });
    await runSync({ userId: user.id, provider: 'PSN' });
    expect(
      await db.userAchievement.findUniqueOrThrow({
        where: {
          userId_achievementId: { userId: user.id, achievementId: game.achievements[0]!.id },
        },
      }),
    ).toMatchObject({ createdAt: unlockedAt });
    expect((await run(user.id)).status).toBe('COMPLETED');
  });

  it('reste en échec si la validation finale en base ne réussit pas', async () => {
    const user = await player();
    vi.spyOn(db, '$transaction').mockRejectedValueOnce(new Error('commit failed'));
    await runSync({ userId: user.id, provider: 'PSN' });
    expect(mocks.psn).toHaveBeenCalledOnce();
    expect(await account(user.id)).toMatchObject({ syncStatus: 'FAILED', lastSyncedAt: null });
    expect((await run(user.id)).status).toBe('FAILED');
    expect(mocks.cards).not.toHaveBeenCalled();
    expect(user.events.at(-1)?.status).toBe('FAILED');
  });

  it('conserve les compteurs et le statut terminé malgré des erreurs de récompense ou d’affichage', async () => {
    const user = await player();
    mocks.cards.mockRejectedValueOnce(new Error('cards offline'));
    mocks.review.mockRejectedValueOnce(new Error('site awards offline'));
    mocks.recent.mockRejectedValueOnce(new Error('recent unlocks offline'));
    mocks.starter.mockRejectedValueOnce(new Error('starter offline'));
    await runSync({ userId: user.id, provider: 'PSN', quiet: true });
    expect(await account(user.id)).toMatchObject({
      syncStatus: 'COMPLETED',
      syncError: null,
      lastSyncedAt: expect.any(Date),
    });
    expect(await run(user.id)).toMatchObject({
      status: 'COMPLETED',
      games: 2,
      achievements: 3,
      error: null,
    });
    expect(user.events.at(-1)).toMatchObject({
      status: 'COMPLETED',
      achievements: 3,
      processed: 2,
      quiet: true,
      rewards: [],
    });
    expect(mocks.error).toHaveBeenCalledTimes(4);
  });

  it('importe sans révéler d’anciennes cartes si le relevé initial échoue', async () => {
    const user = await player();
    mocks.snapshot.mockRejectedValueOnce(new Error('snapshot unavailable'));
    await runSync({ userId: user.id, provider: 'PSN' });
    expect((await account(user.id)).syncStatus).toBe('COMPLETED');
    expect(mocks.psn).toHaveBeenCalledOnce();
    expect(mocks.cards).not.toHaveBeenCalled();
    expect(user.events.at(-1)?.rewards).toEqual([]);
  });

  it('distingue une reconnexion nécessaire d’une erreur inattendue du fournisseur', async () => {
    const revoked = await player(),
      failed = await player();
    mocks.psn
      .mockRejectedValueOnce(new SyncError('sync_psn_token', true))
      .mockRejectedValueOnce(new Error('unexpected'));
    await runSync({ userId: revoked.id, provider: 'PSN' });
    await runSync({ userId: failed.id, provider: 'PSN' });
    expect(await account(revoked.id)).toMatchObject({
      syncStatus: 'NEEDS_RELINK',
      syncError: 'sync_psn_token',
      lastSyncedAt: null,
    });
    expect(await run(revoked.id)).toMatchObject({ status: 'FAILED', error: 'sync_psn_token' });
    expect(await account(failed.id)).toMatchObject({
      syncStatus: 'FAILED',
      syncError: 'sync_failed_retry',
    });
    expect(mocks.cards).not.toHaveBeenCalled();
    expect(mocks.starter).not.toHaveBeenCalled();
  });

  it('ne laisse pas un compte bloqué si la création du journal échoue', async () => {
    const user = await player();
    vi.spyOn(db.syncRun, 'create').mockRejectedValueOnce(new Error('journal offline'));
    await expect(runSync({ userId: user.id, provider: 'PSN' })).rejects.toThrow('journal offline');
    expect((await account(user.id)).syncStatus).toBe('FAILED');
    expect(user.events.at(-1)).toMatchObject({ status: 'FAILED', error: 'sync_failed_retry' });
    expect(mocks.psn).not.toHaveBeenCalled();
  });

  it('ne traite qu’une fois deux jobs concurrents du même compte', async () => {
    const user = await player();
    let finish!: (value: { games: number; achievements: number }) => void;
    mocks.psn.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const first = runSync({ userId: user.id, provider: 'PSN' });
    await vi.waitFor(() => expect(mocks.psn).toHaveBeenCalledOnce());
    await runSync({ userId: user.id, provider: 'PSN' });
    expect(mocks.psn).toHaveBeenCalledOnce();
    finish({ games: 1, achievements: 0 });
    await first;
    expect(await db.syncRun.count({ where: { userId: user.id } })).toBe(1);
    expect((await account(user.id)).syncStatus).toBe('COMPLETED');
  });

  it('réserve la tournée légère à Steam déjà importé', async () => {
    const psn = await player('PSN', true),
      steam = await player('STEAM', true),
      initial = await player('STEAM');
    await runSync({ userId: psn.id, provider: 'PSN', light: true });
    expect(mocks.psn).toHaveBeenCalledOnce();
    expect(mocks.daily).not.toHaveBeenCalled();
    await runSync({ userId: steam.id, provider: 'STEAM', light: true });
    expect(mocks.daily).toHaveBeenCalledWith(steam.id);
    expect(mocks.steam).not.toHaveBeenCalled();
    await runSync({ userId: initial.id, provider: 'STEAM', light: true });
    expect(mocks.steam).toHaveBeenCalledOnce();
    expect(mocks.daily).toHaveBeenCalledOnce();
  });

  it('reste terminé si un observateur de progression ou le suivi Steam échoue', async () => {
    const user = await player('STEAM');
    stops.push(
      onSync(user.id, () => {
        throw new Error('disconnected observer');
      }),
    );
    mocks.after.mockRejectedValueOnce(new Error('live followup failed'));
    await expect(runSync({ userId: user.id, provider: 'STEAM' })).resolves.toBeUndefined();
    expect((await account(user.id)).syncStatus).toBe('COMPLETED');
    expect((await run(user.id)).status).toBe('COMPLETED');
    expect(user.events.at(-1)?.status).toBe('COMPLETED');
  });
});
