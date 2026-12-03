import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
import { Prisma } from '#prisma';
import { db } from './db';
import * as accounts from './accounts';
import {
  cancelBioCheck,
  confirmBioCheck,
  pendingBioCheck,
  startBioCheck,
  type BioProvider,
} from './bio-check';
import { readMerge } from './merge';
import { PREFIX, setupIntegration } from './test-helpers';
import { bioActions } from '../../routes/compte/bio-actions.server';

const mocks = vi.hoisted(() => ({ psn: vi.fn(), retro: vi.fn(), sync: vi.fn() }));
vi.mock('./providers/psn', async (original) => ({
  ...(await original<typeof import('./providers/psn')>()),
  findPsnProfile: mocks.psn,
}));
vi.mock('./providers/retro', async (original) => ({
  ...(await original<typeof import('./providers/retro')>()),
  findRetroProfile: mocks.retro,
}));
vi.mock('./sync/scheduling', async (original) => ({
  ...(await original<typeof import('./sync/scheduling')>()),
  enqueueSync: mocks.sync,
}));
setupIntegration();
beforeEach(() => {
  vi.resetAllMocks();
  mocks.sync.mockResolvedValue(true);
});
afterEach(() => vi.restoreAllMocks());

const unique = () => `${PREFIX}-${Math.random()}`;
const player = () => db.user.create({ data: { handle: unique(), displayName: PREFIX } });
const request = (entries: Record<string, string>) =>
  new Request('http://localhost/compte', { method: 'POST', body: new URLSearchParams(entries) });
const lookup = (provider: BioProvider) => (provider === 'PSN' ? mocks.psn : mocks.retro);
function remote(provider: BioProvider, accountId: string, bio = '') {
  return provider === 'PSN'
    ? { accountId, onlineId: 'PlayerOne', aboutMe: bio, avatarUrl: 'https://test/avatar' }
    : { ulid: accountId, username: 'PlayerOne', motto: bio, avatarUrl: 'https://test/avatar' };
}
async function challenge(userId: string, provider: BioProvider, accountId = unique()) {
  lookup(provider).mockResolvedValue(remote(provider, accountId));
  expect(await startBioCheck(userId, provider, ' PlayerOne ')).toEqual({
    ok: true,
    kind: 'started',
  });
  const pending = await db.psnVerification.findUniqueOrThrow({ where: { userId } });
  lookup(provider).mockResolvedValue(remote(provider, accountId, `Salut ! ${pending.code} merci`));
  return pending;
}

describe.each(['PSN', 'RETRO'] as const)('preuve de profil %s', (provider) => {
  it('reprend une transaction annulée par un conflit d’unicité', async () => {
    const user = await player();
    await challenge(user.id, provider);
    vi.spyOn(accounts, 'resolveIdentityInTransaction').mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('concurrent link', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    expect(await confirmBioCheck(user.id, provider)).toEqual({ ok: true, kind: 'linked' });
    expect(accounts.resolveIdentityInTransaction).toHaveBeenCalledTimes(2);
    expect(mocks.sync).toHaveBeenCalledOnce();
  });

  it('ne vole pas une même identité confirmée simultanément par deux joueurs', async () => {
    const first = await player(),
      second = await player(),
      accountId = unique();
    const a = await challenge(first.id, provider, accountId),
      b = await challenge(second.id, provider, accountId);
    lookup(provider).mockResolvedValue(remote(provider, accountId, `${a.code} ${b.code}`));
    const results = await Promise.all([
      confirmBioCheck(first.id, provider),
      confirmBioCheck(second.id, provider),
    ]);
    expect(results.filter((result) => result.ok && result.kind === 'linked')).toHaveLength(1);
    expect(results.filter((result) => result.ok && result.kind === 'merge')).toHaveLength(1);
    expect(await db.linkedAccount.count({ where: { provider, providerUserId: accountId } })).toBe(
      1,
    );
    expect(mocks.sync).toHaveBeenCalledOnce();
  });

  it('garde aussi les images du profil et du compte dans la transaction', async () => {
    const user = await player(),
      pending = await challenge(user.id, provider);
    await db.linkedAccount.create({
      data: {
        userId: user.id,
        provider,
        providerUserId: pending.accountId,
        displayName: 'Old name',
        avatarUrl: 'https://test/old-avatar',
      },
    });
    await db.user.update({
      where: { id: user.id },
      data: { avatarUrl: 'https://test/old-avatar' },
    });
    const resolve = accounts.resolveIdentityInTransaction;
    vi.spyOn(accounts, 'resolveIdentityInTransaction').mockImplementationOnce(async (...args) => {
      await resolve(...args);
      throw new Error('rollback appearance');
    });
    await expect(confirmBioCheck(user.id, provider)).rejects.toThrow('rollback appearance');
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).avatarUrl).toBe(
      'https://test/old-avatar',
    );
    expect(
      (
        await db.linkedAccount.findUniqueOrThrow({
          where: { userId_provider: { userId: user.id, provider } },
        })
      ).avatarUrl,
    ).toBe('https://test/old-avatar');
    expect(await confirmBioCheck(user.id, provider)).toEqual({ ok: true, kind: 'linked' });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).avatarUrl).toBe(
      'https://test/avatar',
    );
  });

  it('valide le code public, conserve l’identité stable et ne consomme la preuve qu’une fois', async () => {
    const user = await player();
    const pending = await challenge(user.id, provider);
    expect(await confirmBioCheck(user.id, provider)).toEqual({ ok: true, kind: 'linked' });
    const linked = await db.linkedAccount.findUniqueOrThrow({
      where: { userId_provider: { userId: user.id, provider } },
    });
    expect(linked).toMatchObject({
      providerUserId: pending.accountId,
      displayName: 'PlayerOne',
      avatarUrl: 'https://test/avatar',
    });
    expect(linked.profileUrl).toContain(
      provider === 'PSN' ? 'psnprofiles.com/PlayerOne' : 'retroachievements.org/user/PlayerOne',
    );
    expect(lookup(provider)).toHaveBeenLastCalledWith(
      ...(provider === 'PSN' ? ['PlayerOne', true] : [pending.accountId]),
    );
    expect(await confirmBioCheck(user.id, provider)).toEqual({ ok: false, reason: 'expired' });
    expect(mocks.sync).toHaveBeenCalledExactlyOnceWith(user.id, provider);
  });

  it('refuse une identité distante différente et un code seulement partiel', async () => {
    const user = await player(),
      pending = await challenge(user.id, provider);
    lookup(provider).mockResolvedValueOnce(remote(provider, 'different', pending.code));
    expect(await confirmBioCheck(user.id, provider)).toEqual({ ok: false, reason: 'changed' });
    lookup(provider).mockResolvedValueOnce(
      remote(provider, pending.accountId, `X${pending.code}4`),
    );
    expect(await confirmBioCheck(user.id, provider)).toEqual({
      ok: false,
      reason: 'missing_code',
      code: pending.code,
    });
    expect(await pendingBioCheck(user.id, provider)).not.toBeNull();
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it('garde le code en cas de panne ou de profil disparu', async () => {
    const user = await player();
    await challenge(user.id, provider);
    lookup(provider)
      .mockRejectedValueOnce(new Error('platform offline'))
      .mockResolvedValueOnce(null);
    expect(await confirmBioCheck(user.id, provider)).toEqual({ ok: false, reason: 'unavailable' });
    expect(await confirmBioCheck(user.id, provider)).toEqual({ ok: false, reason: 'changed' });
    expect(await pendingBioCheck(user.id, provider)).not.toBeNull();
  });

  it('ignore une ancienne réponse réseau après annulation', async () => {
    const user = await player(),
      pending = await challenge(user.id, provider);
    let release!: () => void;
    lookup(provider).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(remote(provider, pending.accountId, pending.code));
        }),
    );
    const confirming = confirmBioCheck(user.id, provider);
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    await cancelBioCheck(user.id);
    release();
    expect(await confirming).toEqual({ ok: false, reason: 'expired' });
    expect(await db.linkedAccount.count({ where: { userId: user.id } })).toBe(0);
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it('préserve une nouvelle demande quand l’ancienne réponse arrive en retard', async () => {
    const user = await player(),
      pending = await challenge(user.id, provider);
    let release!: () => void;
    lookup(provider).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(remote(provider, pending.accountId, pending.code));
        }),
    );
    const confirming = confirmBioCheck(user.id, provider);
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const replacement = await challenge(user.id, provider);
    release();
    expect(await confirming).toEqual({ ok: false, reason: 'expired' });
    expect((await pendingBioCheck(user.id, provider))?.code).toBe(replacement.code);
    expect(await db.linkedAccount.count({ where: { userId: user.id } })).toBe(0);
  });

  it('ne confirme pas une preuve expirée pendant la lecture distante', async () => {
    const user = await player(),
      pending = await challenge(user.id, provider);
    lookup(provider).mockImplementationOnce(async () => {
      await db.psnVerification.update({
        where: { userId: user.id },
        data: { expiresAt: new Date(0) },
      });
      return remote(provider, pending.accountId, pending.code);
    });
    expect(await confirmBioCheck(user.id, provider)).toEqual({ ok: false, reason: 'expired' });
    expect(await db.linkedAccount.count({ where: { userId: user.id } })).toBe(0);
  });

  it('sérialise deux confirmations sans lancer deux synchronisations', async () => {
    const user = await player();
    await challenge(user.id, provider);
    const results = await Promise.all([
      confirmBioCheck(user.id, provider),
      confirmBioCheck(user.id, provider),
    ]);
    expect(results).toContainEqual({ ok: true, kind: 'linked' });
    expect(results).toContainEqual({ ok: false, reason: 'expired' });
    expect(mocks.sync).toHaveBeenCalledOnce();
  });

  it('annule la liaison et conserve le code si l’écriture de l’identité échoue', async () => {
    const user = await player();
    await challenge(user.id, provider);
    const resolve = accounts.resolveIdentityInTransaction;
    vi.spyOn(accounts, 'resolveIdentityInTransaction').mockImplementationOnce(async (...args) => {
      await resolve(...args);
      throw new Error('write failed');
    });
    await expect(confirmBioCheck(user.id, provider)).rejects.toThrow('write failed');
    expect(await db.linkedAccount.count({ where: { userId: user.id } })).toBe(0);
    expect(await pendingBioCheck(user.id, provider)).not.toBeNull();
    expect(await confirmBioCheck(user.id, provider)).toEqual({ ok: true, kind: 'linked' });
  });

  it('propose une fusion chiffrée sans voler le compte déjà lié', async () => {
    const owner = await player(),
      user = await player();
    const pending = await challenge(user.id, provider);
    await db.linkedAccount.create({
      data: { userId: owner.id, provider, providerUserId: pending.accountId, displayName: 'Owner' },
    });
    const values = new Map<string, string>();
    const cookies = {
      set: (key: string, value: string) => values.set(key, value),
      get: (key: string) => values.get(key),
    } as unknown as Cookies;
    const action = provider === 'PSN' ? bioActions.psnConfirm : bioActions.retroConfirm;
    expect(await action({ locals: { user }, cookies } as never)).toHaveProperty('success');
    expect(readMerge(cookies, user.id)).toMatchObject({
      sourceId: owner.id,
      targetId: user.id,
      provider,
      providerUserId: pending.accountId,
    });
    expect(readMerge(cookies, owner.id)).toBeNull();
    expect(await db.linkedAccount.count({ where: { userId: user.id } })).toBe(0);
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it('garde la preuve lorsqu’un autre compte de la même plateforme est déjà lié', async () => {
    const user = await player();
    await challenge(user.id, provider);
    await db.linkedAccount.create({
      data: { userId: user.id, provider, providerUserId: unique(), displayName: 'Already linked' },
    });
    expect(await confirmBioCheck(user.id, provider)).toEqual({
      ok: false,
      reason: 'provider_taken',
    });
    expect(await pendingBioCheck(user.id, provider)).not.toBeNull();
  });
});

describe('entrée des demandes et réponses HTTP', () => {
  it('valide les pseudos avant la recherche et partage le quota entre plateformes', async () => {
    const user = await player();
    for (const name of ['', 'a', 'spaces here', 'name<script>', null]) {
      expect(await startBioCheck(user.id, 'PSN', name)).toEqual({ ok: false, reason: 'invalid' });
    }
    expect(mocks.psn).not.toHaveBeenCalled();
    mocks.psn.mockResolvedValue(null);
    for (let i = 0; i < 10; i++)
      expect(await startBioCheck(user.id, 'PSN', 'PlayerOne')).toEqual({
        ok: false,
        reason: 'not_found',
      });
    expect(await startBioCheck(user.id, 'RETRO', 'PlayerOne')).toEqual({
      ok: false,
      reason: 'too_fast',
    });
    expect(mocks.retro).not.toHaveBeenCalled();
  });

  it('ne consulte pas la plateforme avec une preuve expirée ou destinée à l’autre plateforme', async () => {
    const user = await player();
    await challenge(user.id, 'PSN');
    expect(await confirmBioCheck(user.id, 'RETRO')).toEqual({ ok: false, reason: 'expired' });
    await db.psnVerification.update({
      where: { userId: user.id },
      data: { expiresAt: new Date(0) },
    });
    expect(await confirmBioCheck(user.id, 'PSN')).toEqual({ ok: false, reason: 'expired' });
    expect(mocks.psn).toHaveBeenCalledOnce();
    expect(mocks.retro).not.toHaveBeenCalled();
  });

  it('conserve les statuts des formulaires et impose la connexion à toutes les actions', async () => {
    const user = await player();
    expect(
      await bioActions.psnStart({ locals: { user }, request: request({ onlineId: '!' }) } as never),
    ).toMatchObject({ status: 400 });
    mocks.retro.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'));
    expect(
      await bioActions.retroStart({
        locals: { user },
        request: request({ username: 'PlayerOne' }),
      } as never),
    ).toMatchObject({ status: 404 });
    expect(
      await bioActions.retroStart({
        locals: { user },
        request: request({ username: 'PlayerOne' }),
      } as never),
    ).toMatchObject({ status: 502 });
    expect(await bioActions.psnConfirm({ locals: { user } } as never)).toMatchObject({
      status: 410,
    });
    await challenge(user.id, 'PSN');
    mocks.psn.mockResolvedValueOnce(remote('PSN', 'wrong'));
    expect(await bioActions.psnConfirm({ locals: { user } } as never)).toMatchObject({
      status: 404,
    });
    const pending = await pendingBioCheck(user.id, 'PSN');
    mocks.psn.mockResolvedValueOnce(remote('PSN', pending!.accountId, 'absent'));
    expect(await bioActions.psnConfirm({ locals: { user } } as never)).toMatchObject({
      status: 409,
    });
    for (const action of Object.values(bioActions)) {
      await expect(action({ locals: {}, request: request({}) } as never)).rejects.toMatchObject({
        status: 303,
      });
    }
  });
});
