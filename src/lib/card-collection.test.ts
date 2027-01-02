import { describe, expect, it } from 'vitest';
import type { EditionKind } from '#prisma';
import {
  bestOwned,
  collectionFloors,
  countCards,
  filterSlots,
  type CollectionSlot,
} from './card-collection';
import type { CardFrameTheme } from './card-frame';

const NOW = Date.UTC(2027, 0, 2);
const ago = (days: number) => new Date(NOW - days * 86_400_000);

function slot(
  name: string,
  theme: CardFrameTheme,
  owned: [EditionKind, number][] = [],
): CollectionSlot {
  return {
    id: name,
    familyKey: name,
    name,
    slug: name,
    platform: 'STEAM',
    console: null,
    totalAchievements: 10,
    artwork: null,
    theme,
    kinds: ['RELIEF', 'VIVANTE', 'MYTHIQUE'],
    owned: owned.map(([kind, days]) => ({
      editionId: `${name}-${kind}`,
      kind,
      assetPath: `/cartes/${name}/1`,
      obtainedAt: ago(days),
      ownerShare: null,
    })),
    progress: null,
    bannerCompletion: null,
    coverId: null,
    guideHref: null,
    steamHref: null,
  };
}

const SLOTS = [
  slot('Hades', 'underworld', [
    ['RELIEF', 40],
    ['MYTHIQUE', 0.5],
  ]),
  slot('Ōkami', 'maple', [['RELIEF', 3]]),
  slot('Ori', 'forest', [['VIVANTE', 100]]),
  slot('Oblivion', 'forest'),
  slot('7 Days to Die', 'shadow', [['RELIEF', 20]]),
];
const layout = (sort: Parameters<typeof collectionFloors>[1]) =>
  collectionFloors(SLOTS, sort, NOW).map((floor) => [floor.id, floor.slots.map((s) => s.name)]);

describe('la collection de cartes', () => {
  it('compte les cartes et montre la plus rare', () => {
    expect(countCards(SLOTS)).toEqual({ have: 5, all: 15 });
    expect(countCards(SLOTS, 'VIVANTE')).toEqual({ have: 1, all: 5 });
    expect(SLOTS.map(bestOwned)).toEqual(['MYTHIQUE', 'RELIEF', 'VIVANTE', null, 'RELIEF']);
  });

  it('range les cartes en étages selon le tri', () => {
    expect(layout('univers')[0]).toEqual(['univers-forest', ['Ori', 'Oblivion']]);
    expect(layout('rarete')).toEqual([
      ['rarete-MYTHIQUE', ['Hades']],
      ['rarete-VIVANTE', ['Ori']],
      ['rarete-RELIEF', ['7 Days to Die', 'Ōkami']],
      ['rarete-aucune', ['Oblivion']],
    ]);
    // Seules les cartes obtenues ont une date ; la dernière édition gagnée compte.
    expect(layout('date')).toEqual([
      ['date-day', ['Hades']],
      ['date-week', ['Ōkami']],
      ['date-month', ['7 Days to Die']],
      ['date-older', ['Ori']],
    ]);
    // Une lettre accentuée rejoint sa lettre, et n'ouvre pas deux fois le même étage.
    expect(layout('nom')).toEqual([
      ['nom-#', ['7 Days to Die']],
      ['nom-H', ['Hades']],
      ['nom-O', ['Oblivion', 'Ōkami', 'Ori']],
    ]);
  });

  it('filtre par nom, par édition et par possession', () => {
    const names = (options: Parameters<typeof filterSlots>[1]) =>
      filterSlots(SLOTS, options).map((s) => s.name);
    expect(names({ q: 'okami' })).toEqual(['Ōkami']);
    expect(names({ show: 'missing' })).toEqual(['Oblivion']);
    expect(names({ show: 'owned', only: 'VIVANTE' })).toEqual(['Ori']);
    expect(names({ show: 'missing', only: 'MYTHIQUE' })).toHaveLength(4);
  });
});
