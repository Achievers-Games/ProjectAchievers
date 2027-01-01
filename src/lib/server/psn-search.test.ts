import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock('psn-api', () => ({
  makeUniversalSearch: mocks.search,
  exchangeNpssoForAccessCode: async () => 'code',
  exchangeAccessCodeForAuthTokens: async () => ({
    accessToken: 'a',
    refreshToken: 'r',
    expiresIn: 3600,
  }),
}));
vi.mock('./service-token', () => ({ notePsnToken: async () => {} }));
vi.mock('./psn-npsso', () => ({ psnNpsso: () => 'npsso' }));

import { searchPsnForLinking } from './psn-search';

const answer = (...accounts: [string, string?][]) => ({
  domainResponses: [
    {
      results: accounts.map(([onlineId, avatarUrl = '']) => ({
        socialMetadata: { onlineId, avatarUrl },
      })),
    },
  ],
});
beforeEach(() => mocks.search.mockReset());

it('classe les pseudos par ressemblance et passe les avatars en https', async () => {
  mocks.search.mockResolvedValue(
    answer(
      ['Autre'],
      ['xPlayerOne'],
      ['PlayerOneX', 'http://psn/a.png'],
      ['PlayerOne', 'https://psn/b.png'],
      ['PlayerOneY'],
    ),
  );
  expect(await searchPsnForLinking('a', ' playerone ')).toEqual([
    { onlineId: 'PlayerOne', avatarUrl: 'https://psn/b.png' },
    { onlineId: 'PlayerOneX', avatarUrl: 'https://psn/a.png' },
    { onlineId: 'PlayerOneY', avatarUrl: null },
    { onlineId: 'xPlayerOne', avatarUrl: null },
    { onlineId: 'Autre', avatarUrl: null },
  ]);
  await searchPsnForLinking('b', 'PLAYERONE');
  expect(mocks.search).toHaveBeenCalledOnce();
});

it('n’interroge pas Sony pour une saisie trop courte ou invalide', async () => {
  for (const term of ['', 'ab', '1abc', 'a b c', 'a'.repeat(17)])
    expect(await searchPsnForLinking('c', term)).toEqual([]);
  expect(mocks.search).not.toHaveBeenCalled();
});

it('reste vide quand Sony échoue, sans garder l’échec en mémoire', async () => {
  mocks.search.mockRejectedValueOnce(new Error('panne'));
  expect(await searchPsnForLinking('d', 'panne')).toEqual([]);
  mocks.search.mockResolvedValue(answer(['panne']));
  expect(await searchPsnForLinking('d', 'panne')).toHaveLength(1);
});

it('limite les recherches de chaque joueur', async () => {
  mocks.search.mockResolvedValue(answer(['abc']));
  for (let i = 0; i < 45; i++) await searchPsnForLinking('e', `joueur${i}`);
  expect(mocks.search).toHaveBeenCalledTimes(40);
});
