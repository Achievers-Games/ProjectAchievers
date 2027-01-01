import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ART_HEIGHT,
  ART_RATIO,
  boxPosition,
  cardFocus,
  cardPosition,
  cardRatio,
  COVER_WIDTH,
  HEADER_RATIO,
  HERO_RATIO,
  JACKET_WIDTH,
  SPINE_WIDTH,
} from './card-art';
import { CARD_CATALOGUE, CARD_DRAFTS } from './card-catalogue';

/** La taille d'un JPEG, lue dans son en-tête. */
function jpegSize(path: string) {
  const data = readFileSync(path);
  for (let at = 2; at < data.length; at += 2 + data.readUInt16BE(at + 2)) {
    const marker = data.readUInt8(at + 1);
    if (marker >= 0xc0 && marker <= 0xc3)
      return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)];
  }
  return [];
}

describe('zone montrée d’une illustration', () => {
  it('a une image fixe à son format exact', () => {
    for (const game of [...CARD_CATALOGUE, ...CARD_DRAFTS])
      for (const entry of [game, ...(game.illustrations ?? [])])
        if (entry.fitted)
          for (const folder of Object.values(entry.editions))
            expect(jpegSize(`static/_proto/${folder}/full.jpg`), folder).toEqual([1188, 620]);
  });

  it('sert telle quelle à la carte et à la jaquette dépliée', () => {
    const path = '/cartes/stray/2/';
    expect(cardRatio(path)).toBe(ART_RATIO);
    expect(cardPosition(path)).toBe(50);
    expect(boxPosition('jacket', cardFocus(path), cardRatio(path))).toBe(50);
    expect(boxPosition('cover', cardFocus(path), cardRatio(path))).toBe(100);
  });

  it('montre aussi la même chose d’une carte à l’ancien format', () => {
    const path = '/cartes/hades/1/';
    expect(cardPosition(path)).toBe(boxPosition('jacket', cardFocus(path), HEADER_RATIO));
    expect(cardPosition('https://cdn.example/header.jpg')).toBe(50);
    expect(cardPosition(null)).toBe(50);
  });

  it('montre fermée les mêmes morceaux d’image que dépliée', () => {
    for (const ratio of [HERO_RATIO, HEADER_RATIO])
      for (const focus of [0, 20, 50, 70, 80, 100]) {
        const width = ART_HEIGHT * ratio;
        const start = (side: 'cover' | 'spine' | 'jacket', size: number) =>
          (boxPosition(side, focus, ratio) / 100) * (width - size);
        const jacket = start('jacket', JACKET_WIDTH);
        expect(jacket).toBeGreaterThanOrEqual(0);
        expect(jacket + JACKET_WIDTH).toBeLessThanOrEqual(width + 0.1);
        expect(start('spine', SPINE_WIDTH) - jacket).toBeCloseTo(COVER_WIDTH, 0);
        expect(start('cover', COVER_WIDTH) - jacket).toBeCloseTo(COVER_WIDTH + SPINE_WIDTH, 0);
      }
  });

  it('met le sujet au centre de la face quand la jaquette tient dans l’image', () => {
    const width = ART_HEIGHT * HERO_RATIO;
    const start = (boxPosition('cover', 70, HERO_RATIO) / 100) * (width - COVER_WIDTH);
    expect(start + COVER_WIDTH / 2).toBeCloseTo(0.7 * width, 0);
  });
});
