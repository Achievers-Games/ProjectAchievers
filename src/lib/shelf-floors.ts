import { m } from '#lib/paraglide/messages';
import { tierLabel } from '#lib/labels';

/**
 * Les étages de l'étagère : chaque tri a les siens, et leur étiquette dit où l'on est. Un étage
 * réunit des jeux qui se suivent déjà dans la liste : ses paliers doivent mesurer ce que mesure le
 * tri (`library-page.ts`), sinon le même étage reviendrait deux fois.
 */
export type FloorSort =
  'nom' | 'recent' | 'progression' | 'succes' | 'rarete' | 'note' | 'difficulte';

export interface Floor {
  by: FloorSort;
  /** La lettre, ou le rang du palier dans la liste de son tri. */
  step: string | number;
}

interface FloorGame {
  name: string;
  totalAchievements: number;
  progress: { completion: number } | null;
  /** Le niveau de la carte gagnée, 0 tant que le jeu n'est pas fini. */
  tier: number;
  target: number;
  next: { completion: number } | null;
  lastUnlockedAt?: Date | null;
  /** Le catalogue public se trie sur la mise à jour du jeu, faute de joueur. */
  updatedAt?: Date | null;
  review: { rating: number; difficulty: number | null; count: number } | null;
}

interface Step {
  /** La plus petite valeur de l'étage. */
  from: number;
  label: () => string;
}

/** Le % de complétion. Pour passer aux dizaines, il suffit de changer cette liste. */
const PROGRESS: Step[] = [
  { from: 100, label: m.floor_done },
  { from: 75, label: m.floor_almost },
  { from: 25, label: m.floor_ongoing },
  { from: Number.MIN_VALUE, label: m.floor_started },
  { from: 0, label: m.floor_untouched },
];
/** En jours d'ancienneté, comptés à rebours : la semaine du 1er janvier déborde de son année. */
const RECENT: Step[] = [
  { from: -7, label: m.floor_week },
  { from: -30, label: m.floor_month },
  { from: -365, label: m.floor_year },
  { from: -Infinity, label: m.floor_older },
];
const ACHIEVEMENTS: Step[] = [
  { from: 100, label: () => m.floor_achievements_over({ from: 100 }) },
  { from: 50, label: () => m.floor_achievements({ from: 50, to: 99 }) },
  { from: 20, label: () => m.floor_achievements({ from: 20, to: 49 }) },
  { from: 1, label: () => m.floor_achievements({ from: 1, to: 19 }) },
  { from: 0, label: m.floor_no_achievement },
];
/** La note pondérée du classement, pas la moyenne affichée : d'où des mots plutôt que des notes. */
const RATING: Step[] = [
  { from: 14, label: m.floor_best_rated },
  { from: 12, label: m.floor_well_rated },
  { from: -Infinity, label: m.floor_less_rated },
];
/** Les bornes du filtre de difficulté (`DIFFICULTY_RANGES`). */
const DIFFICULTY: Step[] = [
  { from: 7, label: m.difficulty_hard },
  { from: 4, label: m.difficulty_medium },
  { from: 0, label: m.difficulty_easy },
];

const STEPS = {
  progression: PROGRESS,
  recent: RECENT,
  succes: ACHIEVEMENTS,
  note: RATING,
  difficulte: DIFFICULTY,
};

const DAY = 86_400_000;
/** Ces lettres ne se décomposent pas, mais se rangent avec celle-ci. */
const LETTERS: Record<string, string> = { Œ: 'O', Ø: 'O', Æ: 'A', Ł: 'L', Đ: 'D', ẞ: 'S', ß: 'S' };

/** « É » se range à E, un chiffre à « 0–9 », un signe ou une écriture sans alphabet à « # ». */
export function floorLetter(name: string) {
  const first = [...name.trim().normalize('NFKD').toUpperCase()][0] ?? '';
  const letter = LETTERS[first] ?? first;
  if (/\p{N}/u.test(letter)) return '0–9';
  return /[A-Z\p{Script=Greek}\p{Script=Cyrillic}]/u.test(letter) ? letter : '#';
}

function measure(game: FloorGame, sort: keyof typeof STEPS, ongoing: boolean, now: number) {
  if (sort === 'succes') return game.totalAchievements;
  if (sort === 'difficulte') return game.review?.difficulty ?? null;
  if (sort === 'note') {
    // La même note pondérée que `reviewStats` : trois avis fictifs à 12.
    return game.review
      ? (game.review.rating * game.review.count + 36) / (game.review.count + 3)
      : null;
  }
  if (sort === 'recent') {
    const date = game.lastUnlockedAt ?? game.updatedAt;
    return date ? (date.getTime() - now) / DAY : null;
  }
  // Parmi les jeux à finir, une carte déjà gagnée se range selon sa prochaine version.
  if (game.tier && game.progress && game.progress.completion >= 100)
    return ongoing && game.next ? game.next.completion : 100;
  return game.progress?.completion ?? 0;
}

export function floorOf(
  game: FloorGame,
  { sort, ongoing, now }: { sort: FloorSort; ongoing: boolean; now: number },
): Floor {
  if (sort === 'nom') return { by: sort, step: floorLetter(game.name) };
  if (sort === 'rarete') return { by: sort, step: game.tier || game.target };
  const value = measure(game, sort, ongoing, now);
  // -1 : rien à mesurer, le dernier étage.
  return { by: sort, step: value === null ? -1 : STEPS[sort].findIndex((s) => value >= s.from) };
}

export function floorLabel({ by, step }: Floor) {
  if (by === 'nom') return String(step);
  if (by === 'rarete') return tierLabel(Number(step));
  const found = STEPS[by][Number(step)];
  if (found) return found.label();
  return by === 'recent' ? m.floor_never() : m.floor_no_review();
}

/** En dessous, une lettre partage son étage avec ses voisines : une boîte seule y semblerait perdue. */
export const SMALL_FLOOR = 8;

/** Découpe la liste en étages, sans en changer l'ordre. `start` : la place du premier jeu. */
export function shelfFloors<T extends { floor: Floor }>(games: T[]) {
  const floors: { floor: Floor; start: number; games: T[] }[] = [];
  for (const [index, game] of games.entries()) {
    const last = floors.at(-1);
    if (last && last.floor.by === game.floor.by && last.floor.step === game.floor.step)
      last.games.push(game);
    else floors.push({ floor: game.floor, start: index, games: [game] });
  }
  return floors.map((floor) => ({
    ...floor,
    shared: floor.floor.by === 'nom' && floor.games.length < SMALL_FLOOR,
  }));
}
