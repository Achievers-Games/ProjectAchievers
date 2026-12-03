import { beforeEach, describe, expect, it, vi } from 'vitest';
import { globals } from '../globals';
import { boss, stopWorkers, JOB_EXPIRATION, SYNC_QUEUE } from './broker';

const mocks = vi.hoisted(() => ({
  construct: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
  on: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  error: vi.fn(),
}));
vi.mock('../env', () => ({ env: () => ({ DATABASE_URL: 'postgresql://test' }) }));
vi.mock('#lib/logger', () => ({ logger: () => ({ error: mocks.error }) }));
vi.mock('pg-boss', () => ({
  PgBoss: class {
    constructor() {
      mocks.construct();
    }
    on = mocks.on;
    start = mocks.start;
    stop = mocks.stop;
    createQueue = mocks.create;
    updateQueue = mocks.update;
  },
}));

beforeEach(() => {
  delete globals.paBoss;
  vi.resetAllMocks();
  for (const fn of [mocks.start, mocks.stop, mocks.create, mocks.update])
    fn.mockResolvedValue(undefined);
});

describe('connexion et reprise de la file de synchronisation', () => {
  it('partage le démarrage et remet à jour les quatre files avec leur durée et leurs reprises', async () => {
    const first = boss(),
      second = boss();
    expect(first).toBe(second);
    expect(await first).toBe(await second);
    expect(mocks.construct).toHaveBeenCalledOnce();
    expect(mocks.start).toHaveBeenCalledOnce();
    expect(mocks.create).toHaveBeenCalledTimes(4);
    expect(mocks.update).toHaveBeenCalledTimes(4);
    for (const [name, options] of mocks.update.mock.calls) {
      expect(options).toEqual({
        expireInSeconds: JOB_EXPIRATION,
        retryLimit: name === SYNC_QUEUE ? 1 : 0,
      });
    }
  });

  it('ferme une connexion dont le démarrage a échoué et permet un nouvel essai', async () => {
    mocks.start.mockRejectedValueOnce(new Error('database offline'));
    await expect(boss()).rejects.toThrow('database offline');
    expect(globals.paBoss).toBeUndefined();
    expect(mocks.stop).toHaveBeenCalledOnce();
    await boss();
    expect(mocks.construct).toHaveBeenCalledTimes(2);
  });

  it('reprend aussi après une création de file interrompue sans remplacer l’erreur initiale', async () => {
    mocks.update.mockRejectedValueOnce(new Error('queue unavailable'));
    mocks.stop.mockRejectedValueOnce(new Error('cleanup failed'));
    await expect(boss()).rejects.toThrow('queue unavailable');
    expect(mocks.error).toHaveBeenCalledOnce();
    expect(globals.paBoss).toBeUndefined();
    await boss();
    expect(mocks.start).toHaveBeenCalledTimes(2);
  });

  it('arrête les workers et recrée une connexion au prochain démarrage', async () => {
    await stopWorkers();
    expect(mocks.stop).not.toHaveBeenCalled();
    const first = await boss();
    await stopWorkers();
    expect(mocks.stop).toHaveBeenCalledWith({ graceful: false, timeout: 5_000 });
    expect(globals.paBoss).toBeUndefined();
    expect(await boss()).not.toBe(first);
  });
});
