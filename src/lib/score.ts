/**
 * Le score du classement, partagé avec les pages qui en montrent le détail.
 *
 * Un succès rapporte selon sa rareté mondiale : le pourcentage se compare d'une plateforme à
 * l'autre, là où leurs propres points ne se comparent pas. Sans taux connu, il compte comme peu
 * commun. Même barème que la saison, mais gardé ici : une saison peut changer le sien.
 */
export const RARITY_CLASSES = ['common', 'uncommon', 'rare', 'epic'] as const;
export type RarityClass = (typeof RARITY_CLASSES)[number];

export const ACHIEVEMENT_POINTS: Record<RarityClass, number> = {
  common: 5,
  uncommon: 10,
  rare: 25,
  epic: 50,
};

/** Paliers de progression d'un jeu : chacun ajoute son propre pourcentage aux points du jeu. */
export const COMPLETION_STEP = 25;
/** 25 %, 50 %, 75 % et 100 %. */
export const COMPLETION_STEPS = [1, 2, 3, 4].map((step) => step * COMPLETION_STEP);

/** Les seuils des classes, en part de joueurs qui ont le succès ; le même découpage qu'en SQL. */
export const rarityClassOf = (rarity: number | null | undefined): RarityClass =>
  rarity == null || rarity <= 0
    ? 'uncommon'
    : rarity > 50
      ? 'common'
      : rarity >= 20
        ? 'uncommon'
        : rarity >= 5
          ? 'rare'
          : 'epic';

/** Le palier atteint, de 0 à 4 : un quart du jeu chacun. */
export const stepOf = (completion: number) =>
  Math.floor(Math.min(Math.max(completion, 0), 100) / COMPLETION_STEP);

/** Les points d'un jeu : ses succès, plus le palier atteint en bonus du même pourcentage. */
export const gameScore = (points: number, completion: number) =>
  Math.floor((points * (100 + stepOf(completion) * COMPLETION_STEP)) / 100);

/**
 * Le prochain palier d'un jeu : combien de succès manquent, et ce qu'il ajoute aux points déjà
 * gagnés. Les succès qui restent à débloquer rapporteront en plus.
 */
export function nextStep(
  progress: { completion: number; unlocked: number; total: number },
  points: number,
) {
  const step = stepOf(progress.completion);
  if (step >= COMPLETION_STEPS.length || progress.total <= 0) return null;
  const percent = (step + 1) * COMPLETION_STEP;
  return {
    percent,
    missing: Math.max(1, Math.ceil((percent * progress.total) / 100) - progress.unlocked),
    bonus: Math.floor((points * (100 + percent)) / 100) - gameScore(points, progress.completion),
  };
}

/** Un jeu qui pèse dans le score d'un joueur. */
export interface ScoredGame {
  name: string;
  slug: string;
  points: number;
}

/** D'où viennent les points d'un joueur : ses succès par rareté, puis le bonus de chaque palier. */
export interface ScoreBreakdown {
  achievements: Record<RarityClass, number>;
  /** Un palier par entrée, du 25 % au 100 % : les jeux qui l'ont atteint et leur bonus. */
  steps: { percent: number; games: number; bonus: number }[];
  /** Les jeux qui rapportent le plus, sans les jeux adultes ni ceux pas encore vérifiés. */
  best: ScoredGame[];
}

export const achievementPointsOf = (breakdown: ScoreBreakdown) =>
  RARITY_CLASSES.reduce(
    (sum, rarity) => sum + breakdown.achievements[rarity] * ACHIEVEMENT_POINTS[rarity],
    0,
  );
