import { describe, expect, it } from 'vitest';
import { pageLinks } from './pagination';

describe('pages proposées sous une longue liste', () => {
  it('montre toutes les pages d’une liste courte', () => {
    expect(pageLinks(1, 3)).toEqual([1, 2, 3]);
    expect(pageLinks(1, 0)).toEqual([]);
  });

  it('garde les extrémités, les voisines et une page sur dix', () => {
    expect(pageLinks(24, 43)).toEqual([
      1, 10, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 40, 43,
    ]);
  });

  it('met chaque page à deux liens de la première', () => {
    const total = 137;
    const reached = new Set(pageLinks(1, total).flatMap((page) => pageLinks(page, total)));
    expect(reached.size).toBe(total);
  });
});
