import { describe, expect, it } from 'vitest';
import { seasonFramesFor } from './season';

describe('cadres de la saison Finish Them', () => {
  it('débloque le cadre fixe exactement à 500 points et les deux cadres à 2 000', () => {
    expect(seasonFramesFor(0)).toEqual([]);
    expect(seasonFramesFor(499)).toEqual([]);
    expect(seasonFramesFor(500)).toEqual(['scorpion-static']);
    expect(seasonFramesFor(1999)).toEqual(['scorpion-static']);
    expect(seasonFramesFor(2000)).toEqual(['scorpion-static', 'scorpion']);
    expect(seasonFramesFor(10000)).toEqual(['scorpion-static', 'scorpion']);
  });
});
