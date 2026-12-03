import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRequestedGames, importUnknown, steamDailyPass } from './steam-catchup';
import { SyncError } from './errors';

const mocks = vi.hoisted(() => ({
  counts: vi.fn(),
  add: vi.fn(),
  owned: vi.fn(),
  app: vi.fn(),
  live: vi.fn(),
  library: vi.fn(),
  recent: vi.fn(),
  profile: vi.fn(),
  rows: vi.fn(),
  look: vi.fn(),
}));
vi.mock('../db', () => ({
  db: { linkedAccount: { findUnique: mocks.profile }, userGame: { findMany: mocks.rows } },
}));
vi.mock('./steam-http', () => ({
  achievementCounts: mocks.counts,
  fetchOwnedApps: mocks.owned,
  fetchLibrary: mocks.library,
  fetchRecentGames: mocks.recent,
  fetchTopAchievements: vi.fn(),
  steamPrivacy: () => null,
}));
vi.mock('./steam-catalog', () => ({ addSteamGame: mocks.add }));
vi.mock('./steam-storefront', () => ({ steamAppInfo: mocks.app }));
vi.mock('./steam-progress', () => ({ steamPlayedAt: vi.fn(), recentlyPlayedAt: vi.fn() }));
vi.mock('./live-game', () => ({ runLiveGame: mocks.live }));
vi.mock('./store', () => ({ REMOVAL_CONFIRM: 60_000 }));
vi.mock('./steam-look', () => ({ refreshLook: mocks.look, accountSelect: {} }));
vi.mock('./steam-privacy', () => ({ resyncUnhidden: vi.fn() }));
vi.mock('#lib/logger', () => ({ logger: () => ({ error: vi.fn() }) }));

const game = { appid: 42, name: 'Test game', playtime_forever: 10 };
let sequence = 0;
const users = new Set<string>();
function user() {
  const id = `discovery-${++sequence}`;
  users.add(id);
  return id;
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-03T12:00:00Z'));
  mocks.counts.mockResolvedValue(new Map([[42, { total: 1 }]]));
  mocks.add.mockResolvedValue(undefined);
  mocks.owned.mockResolvedValue([game]);
  mocks.app.mockResolvedValue(null);
  mocks.live.mockResolvedValue(0);
  mocks.look.mockResolvedValue(undefined);
});
afterEach(() => {
  for (const id of users) clearRequestedGames(id);
  users.clear();
  vi.useRealTimers();
});

describe('découverte des jeux Steam', () => {
  it('retente un import échoué après cinq minutes sans le relancer à chaque passage', async () => {
    const id = user();
    mocks.add.mockRejectedValueOnce(new Error('temporary import failure'));
    await importUnknown(id, 'steam', [game], true);
    await importUnknown(id, 'steam', [game], true);
    expect(mocks.add).toHaveBeenCalledOnce();
    vi.setSystemTime(Date.now() + 5 * 60_000);
    await importUnknown(id, 'steam', [game], true);
    expect(mocks.add).toHaveBeenCalledTimes(2);
    expect(mocks.live).toHaveBeenCalledOnce();
  });

  it('reprend aussi après une bibliothèque indisponible', async () => {
    const id = user();
    mocks.owned.mockRejectedValueOnce(new SyncError('sync_steam_private'));
    await importUnknown(id, 'steam', [game]);
    expect(mocks.add).not.toHaveBeenCalled();
    await importUnknown(id, 'steam', [game]);
    expect(mocks.owned).toHaveBeenCalledOnce();
    vi.setSystemTime(Date.now() + 5 * 60_000);
    await importUnknown(id, 'steam', [game]);
    expect(mocks.add).toHaveBeenCalledOnce();
  });

  it('ne double pas une tentative toujours en cours, même au-delà du délai de reprise', async () => {
    const id = user();
    let finish!: () => void;
    mocks.add.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const first = importUnknown(id, 'steam', [game], true);
    await vi.waitFor(() => expect(mocks.add).toHaveBeenCalledOnce());
    vi.setSystemTime(Date.now() + 6 * 60_000);
    clearRequestedGames(id);
    await importUnknown(id, 'steam', [game], true);
    expect(mocks.add).toHaveBeenCalledOnce();
    finish();
    await first;
    await importUnknown(id, 'steam', [game], true);
    expect(mocks.add).toHaveBeenCalledOnce();
  });

  it('déduplique les jeux d’une demande, mais isole les joueurs', async () => {
    await importUnknown(user(), 'steam-one', [game, game], true);
    await importUnknown(user(), 'steam-two', [game], true);
    expect(mocks.add).toHaveBeenCalledTimes(2);
    expect(mocks.counts).toHaveBeenCalledWith('steam-one', [42]);
  });

  it('importe un jeu sans succès pour son temps de jeu, sans relire ses succès', async () => {
    mocks.counts.mockResolvedValue(new Map([[42, { total: 0 }]]));
    const id = user();
    await importUnknown(id, 'steam', [game], true);
    expect(mocks.add).toHaveBeenCalledWith(id, game, true);
    expect(mocks.live).not.toHaveBeenCalled();
  });

  it('ne confond pas un décompte manquant avec un jeu sans succès', async () => {
    mocks.counts.mockResolvedValue(new Map());
    const id = user();
    await importUnknown(id, 'steam', [game], true);
    expect(mocks.add).toHaveBeenCalledWith(id, game, false);
    expect(mocks.live).toHaveBeenCalledOnce();
  });

  it('poursuit la découverte si le premier jeu est illisible', async () => {
    const id = user(),
      second = { ...game, appid: 43 };
    mocks.add.mockRejectedValueOnce(new Error('unreadable game'));
    await importUnknown(id, 'steam', [game, second], true);
    expect(mocks.add).toHaveBeenCalledTimes(2);
    expect(mocks.live).toHaveBeenCalledExactlyOnceWith(id, 'steam', '43', 10);
  });

  it('ne laisse pas une panne de la boutique bloquer les autres jeux gratuits', async () => {
    const id = user(),
      second = { ...game, appid: 43 };
    mocks.owned.mockResolvedValue([]);
    mocks.app
      .mockRejectedValueOnce(new Error('store unavailable'))
      .mockResolvedValueOnce({ free: true, name: second.name });
    await importUnknown(id, 'steam', [game, second]);
    expect(mocks.add).toHaveBeenCalledExactlyOnceWith(id, second, false);
  });

  it('n’accorde pas un jeu emprunté, mais accepte un jeu gratuit', async () => {
    mocks.owned.mockResolvedValue([]);
    const denied = user(),
      free = user();
    await importUnknown(denied, 'steam-one', [game]);
    expect(mocks.add).not.toHaveBeenCalled();
    mocks.app.mockResolvedValue({ free: true, name: 'Free game' });
    await importUnknown(free, 'steam-two', [game]);
    expect(mocks.add).toHaveBeenCalledOnce();
    expect(mocks.add).toHaveBeenCalledWith(free, game, false);
  });

  it('permet une nouvelle découverte au retour d’un joueur, sans vider les autres joueurs', async () => {
    const first = user(),
      second = user();
    await importUnknown(first, 'steam-one', [game], true);
    await importUnknown(second, 'steam-two', [game], true);
    clearRequestedGames(first);
    await importUnknown(first, 'steam-one', [game], true);
    await importUnknown(second, 'steam-two', [game], true);
    expect(mocks.add).toHaveBeenCalledTimes(3);
  });

  it('poursuit la tournée quotidienne avec la bibliothèque et l’apparence si les jeux récents échouent', async () => {
    const id = user();
    mocks.profile.mockResolvedValue({ userId: id, providerUserId: 'steam' });
    mocks.recent.mockRejectedValue(new Error('recent games unavailable'));
    mocks.library.mockResolvedValue([game]);
    mocks.rows.mockResolvedValue([]);
    await steamDailyPass(id);
    expect(mocks.look).toHaveBeenCalledOnce();
    expect(mocks.add).toHaveBeenCalledWith(id, game, false);
  });
});
