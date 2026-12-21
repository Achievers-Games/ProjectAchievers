import { describe, expect, it, vi } from 'vitest';
import { PublicCache } from './public-cache';

describe('cache public borné', () => {
  it('ne duplique pas une requête encore en vol même si elle dure plus que le TTL', async () => {
    let now = 0,
      finish!: (value: number) => void;
    const cache = new PublicCache(2, () => now);
    const load = vi.fn(
      () =>
        new Promise<number>((resolve) => {
          finish = resolve;
        }),
    );
    const first = cache.read('podium', load);
    await Promise.resolve();
    now = 60_000;
    const second = cache.read('podium', load);
    finish(42);
    expect(await first).toBe(42);
    expect(await second).toBe(42);
    expect(load).toHaveBeenCalledOnce();
  });
  it('partage les requêtes simultanées et expire après le délai', async () => {
    let now = 0;
    const cache = new PublicCache(2, () => now);
    const load = vi.fn(async () => 42);
    expect(await Promise.all([cache.read('podium', load), cache.read('podium', load)])).toEqual([
      42, 42,
    ]);
    expect(load).toHaveBeenCalledOnce();
    now = 15001;
    await cache.read('podium', load);
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("sert l'ancienne valeur pendant une seule relecture en arrière-plan", async () => {
    let now = 0,
      finish!: (value: number) => void;
    const cache = new PublicCache(2, () => now);
    expect(await cache.read('podium', async () => 1)).toBe(1);
    now = 15_001;
    const slow = vi.fn(
      () =>
        new Promise<number>((resolve) => {
          finish = resolve;
        }),
    );
    expect(await cache.read('podium', slow)).toBe(1);
    expect(await cache.read('podium', slow)).toBe(1);
    await Promise.resolve();
    expect(slow).toHaveBeenCalledOnce();
    finish(2);
    await Promise.resolve();
    await Promise.resolve();
    expect(await cache.read('podium', slow)).toBe(2);
  });

  it('relit en arrière-plan après une synchronisation, sans faire attendre', async () => {
    const cache = new PublicCache();
    expect(await cache.read('podium', async () => 1)).toBe(1);
    cache.markStale();
    expect(await cache.read('podium', async () => 2)).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await cache.read('podium', async () => 3)).toBe(2);
  });

  it("garde l'ancienne valeur quand la relecture échoue", async () => {
    const cache = new PublicCache();
    await cache.read('podium', async () => 1);
    cache.markStale();
    expect(
      await cache.read('podium', async () => {
        throw new Error('offline');
      }),
    ).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await cache.read('podium', async () => 2)).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await cache.read('podium', async () => 3)).toBe(2);
  });

  it('ne réintroduit pas une ancienne donnée après invalidation pendant une requête', async () => {
    const cache = new PublicCache();
    let finish!: (value: number) => void;
    const old = cache.read(
      'podium',
      () =>
        new Promise<number>((resolve) => {
          finish = resolve;
        }),
    );
    await Promise.resolve();
    cache.clear();
    expect(await cache.read('podium', async () => 2)).toBe(2);
    finish(1);
    await old;
    expect(await cache.read('podium', async () => 3)).toBe(2);
  });

  it("relit encore une relecture partie avant l'écriture d'un joueur", async () => {
    const cache = new PublicCache();
    expect(await cache.read('podium', async () => 1)).toBe(1);
    cache.markStale();
    let finish!: (value: number) => void;
    const before = vi.fn(
      () =>
        new Promise<number>((resolve) => {
          finish = resolve;
        }),
    );
    expect(await cache.read('podium', before)).toBe(1);
    await Promise.resolve();
    cache.markStale();
    // Une seule relecture à la fois, même quand les écritures se suivent.
    expect(await cache.read('podium', before)).toBe(1);
    expect(before).toHaveBeenCalledOnce();
    finish(2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Arrivée après l'écriture, elle est servie mais aussitôt relue.
    expect(await cache.read('podium', async () => 3)).toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await cache.read('podium', async () => 4)).toBe(3);
  });

  it("relit une première lecture encore en vol au moment d'une écriture", async () => {
    const cache = new PublicCache();
    let finish!: (value: number) => void;
    const old = cache.read(
      'podium',
      () =>
        new Promise<number>((resolve) => {
          finish = resolve;
        }),
    );
    await Promise.resolve();
    cache.markStale();
    finish(1);
    expect(await old).toBe(1);
    expect(await cache.read('podium', async () => 2)).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await cache.read('podium', async () => 3)).toBe(2);
  });

  it('ne garde ni les erreurs ni un nombre illimité de clés', async () => {
    const cache = new PublicCache(2);
    await expect(
      cache.read('a', async () => {
        throw new Error('offline');
      }),
    ).rejects.toThrow('offline');
    expect(await cache.read('a', async () => 1)).toBe(1);
    await cache.read('b', async () => 2);
    await cache.read('c', async () => 3);
    expect(await cache.read('a', async () => 4)).toBe(4);
  });

  it("ne relit un calcul lourd sur écriture qu'une fois son âge minimum atteint", async () => {
    let now = 0;
    const cache = new PublicCache(2, () => now);
    let value = 1;
    const load = vi.fn(async () => value);
    expect(await cache.read('podium', load, 300_000, 120_000)).toBe(1);
    value = 2;
    now = 60_000;
    cache.markStale();
    expect(await cache.read('podium', load, 300_000, 120_000)).toBe(1);
    expect(load).toHaveBeenCalledOnce();
    now = 130_000;
    // Passé l'âge minimum, la valeur est périmée : l'ancienne est servie pendant la relecture.
    expect(await cache.read('podium', load, 300_000, 120_000)).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(load).toHaveBeenCalledTimes(2);
    expect(await cache.read('podium', load, 300_000, 120_000)).toBe(2);
  });

  it('oublie les clés d’un joueur sans toucher aux autres', async () => {
    const cache = new PublicCache(4);
    await cache.read('u1:stats', async () => 1);
    await cache.read('u2:stats', async () => 2);
    cache.forget('u1:');
    expect(await cache.read('u1:stats', async () => 10)).toBe(10);
    expect(await cache.read('u2:stats', async () => 20)).toBe(2);
  });

  it('périme les clés d’un joueur : l’ancienne valeur est servie pendant la relecture', async () => {
    let now = 0;
    const cache = new PublicCache(4, () => now);
    await cache.read('u1:accueil', async () => 1, 60_000);
    await cache.read('u2:accueil', async () => 2, 60_000);
    now = 1_000;
    cache.markStale('u1:');
    expect(await cache.read('u1:accueil', async () => 10, 60_000)).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await cache.read('u1:accueil', async () => 11, 60_000)).toBe(10);
    expect(await cache.read('u2:accueil', async () => 20, 60_000)).toBe(2);
  });
});
