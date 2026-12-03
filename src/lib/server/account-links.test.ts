import { beforeEach, describe, expect, it, vi } from 'vitest';
import { syncLinkedAccount } from './account-links';

const mocks = vi.hoisted(() => ({ account: vi.fn(), enqueue: vi.fn(), refresh: vi.fn() }));
vi.mock('./db', () => ({ db: { linkedAccount: { findUnique: mocks.account } } }));
vi.mock('./sync/scheduling', () => ({
  enqueueSync: mocks.enqueue,
  refreshAccounts: mocks.refresh,
  SYNC_DELAYS: { manual: 600_000 },
}));
vi.mock('./steam-integrity', () => ({ lockSteamAccount: vi.fn() }));
vi.mock('./providers', () => ({ OAUTH_PROVIDERS: { steam: 'STEAM' } }));

beforeEach(() => vi.resetAllMocks());

describe('demande de synchronisation d’un compte', () => {
  it('refuse un compte absent ou déjà en cours sans programmer de tâche', async () => {
    mocks.account
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ syncStatus: 'QUEUED' })
      .mockResolvedValueOnce({ syncStatus: 'SYNCING' });
    expect(await syncLinkedAccount('me', 'STEAM')).toBe('not_linked');
    expect(await syncLinkedAccount('me', 'STEAM')).toBe('busy');
    expect(await syncLinkedAccount('me', 'STEAM')).toBe('busy');
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('respecte le délai manuel et ne rafraîchit que la plateforme demandée', async () => {
    mocks.account.mockResolvedValue({ syncStatus: 'COMPLETED' });
    mocks.refresh.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    expect(await syncLinkedAccount('me', 'PSN')).toBe('wait');
    expect(await syncLinkedAccount('me', 'PSN')).toBeNull();
    expect(mocks.refresh).toHaveBeenLastCalledWith('me', 600_000, false, 'PSN');
  });

  it('autorise une reconnexion sans délai, mais attend si la tâche ne démarre pas', async () => {
    mocks.account.mockResolvedValue({ syncStatus: 'NEEDS_RELINK' });
    mocks.enqueue.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await syncLinkedAccount('me', 'XBOX')).toBeNull();
    expect(await syncLinkedAccount('me', 'XBOX')).toBe('wait');
    expect(mocks.enqueue).toHaveBeenCalledWith('me', 'XBOX');
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
