import type { EditionKind, Platform } from '#prisma';
import { EDITIONS } from './boosters';
import type { CardProgress } from './collection';
import { FRAME_THEMES, type CardFrameTheme } from './card-frame';

/** Une édition que le joueur possède. */
export interface OwnedEdition {
  editionId: string;
  kind: EditionKind;
  assetPath: string;
  obtainedAt: Date | string;
  /** Part des collectionneurs qui l'ont aussi, entre 0 et 1. */
  ownerShare: number | null;
}

/**
 * Une place de la collection : une illustration d'un jeu, avec ses éditions. Pour celles que le
 * joueur n'a pas, le serveur ne dit que leur rareté : l'image reste une surprise.
 */
export interface CollectionSlot {
  id: string;
  familyKey: string;
  name: string;
  slug: string;
  platform: Platform;
  console: string | null;
  totalAchievements: number;
  artwork: string | null;
  theme: CardFrameTheme;
  /** Les éditions qui existent, de la plus courante à la plus rare. */
  kinds: EditionKind[];
  owned: OwnedEdition[];
  /** Avancement du joueur dans ce jeu ; `null` s'il ne l'a pas. */
  progress: CardProgress | null;
  /** Le même, seulement si la carte peut servir de bannière une fois le jeu fini. */
  bannerCompletion: number | null;
  /** L'édition montrée sur la boîte du jeu. */
  coverId: string | null;
  guideHref: string | null;
  steamHref: string | null;
}

export type CollectionSort = 'univers' | 'rarete' | 'date' | 'nom';
export type CollectionShow = 'all' | 'owned' | 'missing';

/** Le titre d'un étage : un univers, une rareté, une période ou une lettre. */
export type CollectionFloorKey =
  | { by: 'univers'; theme: CardFrameTheme }
  | { by: 'rarete'; kind: EditionKind | null }
  | { by: 'date'; period: 'day' | 'week' | 'month' | 'older' }
  | { by: 'nom'; letter: string };

export interface CollectionFloor {
  id: string;
  key: CollectionFloorKey;
  slots: CollectionSlot[];
  have: number;
  all: number;
}

/** La couleur de chaque rareté, la même qu'à l'ouverture d'un booster. */
export const KIND_COLORS = {
  RELIEF: '#60a5fa',
  VIVANTE: '#a78bfa',
  MYTHIQUE: '#fbbf24',
} as const satisfies Record<EditionKind, string>;

const DAY = 86_400_000;
/** Une carte porte « Nouvelle » pendant son premier jour. */
const FRESH = DAY;

const rank = (kind: EditionKind | null) => (kind ? EDITIONS.indexOf(kind) : -1);
export const ownedEdition = (slot: CollectionSlot, kind: EditionKind | null) =>
  slot.owned.find((edition) => edition.kind === kind) ?? null;
/** La plus rare des éditions possédées : celle que la collection montre. */
export const bestOwned = (slot: CollectionSlot) =>
  EDITIONS.findLast((kind) => ownedEdition(slot, kind)) ?? null;
export const isFresh = (edition: OwnedEdition, now = Date.now()) =>
  now - new Date(edition.obtainedAt).getTime() < FRESH;

export const countCards = (slots: CollectionSlot[], kind?: EditionKind) => ({
  have: slots.reduce((n, s) => n + s.owned.filter((e) => !kind || e.kind === kind).length, 0),
  all: slots.reduce((n, s) => n + s.kinds.filter((k) => !kind || k === kind).length, 0),
});

const plain = (text: string) => text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase();
const byName = (a: CollectionSlot, b: CollectionSlot) =>
  a.name.localeCompare(b.name) || (a.artwork ?? '').localeCompare(b.artwork ?? '');
const byBest = (a: CollectionSlot, b: CollectionSlot) =>
  rank(bestOwned(b)) - rank(bestOwned(a)) || byName(a, b);
const latest = (slot: CollectionSlot) =>
  Math.max(0, ...slot.owned.map((edition) => new Date(edition.obtainedAt).getTime()));

export function filterSlots(
  slots: CollectionSlot[],
  { q = '', show = 'all', only = null }: FilterOptions,
) {
  const search = plain(q.trim());
  return slots.filter(
    (slot) =>
      (!search || plain(`${slot.name} ${slot.artwork ?? ''}`).includes(search)) &&
      (!only || slot.kinds.includes(only)) &&
      (show === 'all' ||
        (show === 'owned') === Boolean(only ? ownedEdition(slot, only) : slot.owned.length)),
  );
}
interface FilterOptions {
  q?: string;
  show?: CollectionShow;
  only?: EditionKind | null;
}

/** Chaque tri range la collection en étages, comme les boîtes de la page Jeux. */
export function collectionFloors(
  slots: CollectionSlot[],
  sort: CollectionSort,
  now = Date.now(),
): CollectionFloor[] {
  const floor = (id: string, key: CollectionFloorKey, list: CollectionSlot[]) => ({
    id,
    key,
    slots: list,
    ...countCards(list),
  });
  const filled = (floors: CollectionFloor[]) => floors.filter((entry) => entry.slots.length);

  if (sort === 'univers')
    return filled(
      FRAME_THEMES.map((theme) =>
        floor(
          `univers-${theme}`,
          { by: 'univers', theme },
          slots.filter((slot) => slot.theme === theme).toSorted(byBest),
        ),
      ),
    ).toSorted((a, b) => b.slots.length - a.slots.length);
  if (sort === 'rarete')
    return filled(
      [...EDITIONS.toReversed(), null].map((kind) =>
        floor(
          `rarete-${kind ?? 'aucune'}`,
          { by: 'rarete', kind },
          slots.filter((slot) => bestOwned(slot) === kind).toSorted(byName),
        ),
      ),
    );
  if (sort === 'nom') {
    const letters = Map.groupBy(slots.toSorted(byName), (slot) => {
      const letter = plain(slot.name).charAt(0).toUpperCase();
      return /\p{L}/u.test(letter) ? letter : '#';
    });
    return [...letters].map(([letter, list]) =>
      floor(`nom-${letter}`, { by: 'nom', letter }, list),
    );
  }
  const mine = slots
    .filter((slot) => slot.owned.length)
    .toSorted((a, b) => latest(b) - latest(a) || byName(a, b));
  const periods = [
    ['day', 1],
    ['week', 7],
    ['month', 30],
    ['older', Infinity],
  ] as const;
  return filled(
    periods.map(([period, days], index) => {
      const from = index ? periods[index - 1]![1] : -Infinity;
      return floor(
        `date-${period}`,
        { by: 'date', period },
        mine.filter((slot) => {
          const age = (now - latest(slot)) / DAY;
          return age >= from && age < days;
        }),
      );
    }),
  );
}
