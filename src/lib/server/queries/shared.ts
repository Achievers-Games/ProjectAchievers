import { Prisma, type Platform } from '#prisma';
import { TIERS } from '#lib/collection';
import type { LibraryCard } from '../library';
import {
  ACHIEVEMENT_POINTS,
  COMPLETION_STEP,
  COMPLETION_STEPS,
  RARITY_CLASSES,
  type RarityClass,
  type ScoreBreakdown,
  type ScoredGame,
} from '#lib/score';

export const PAGE_SIZE = 36;
export const MAX_SHOWCASE = 8;

/**
 * Un joueur qui cache son temps de jeu Steam garde sa collection, mais ne se classe pas : sans
 * ce temps, rien ne permet de vérifier ses déblocages. `alias` : la table `User` de la requête.
 */
export const rankedUser = (alias: string) => Prisma.sql`NOT EXISTS (
  SELECT 1 FROM "LinkedAccount" hidden_playtime
  WHERE hidden_playtime."userId" = ${Prisma.raw(`${alias}.id`)}
    AND hidden_playtime.provider = 'STEAM' AND hidden_playtime."playtimeHidden"
)`;

/** Les jeux adultes restent masqués tant que le visiteur ne les a pas demandés. */
export const visibleGames = (showAdult = false) =>
  (showAdult ? {} : { adultOnly: false }) satisfies Prisma.GameWhereInput;

/** Un jeu Steam pas encore classé pourrait être un jeu adulte : il reste hors des fils publics. */
export const publicGames = {
  adultOnly: false,
  OR: [{ platform: { not: 'STEAM' } }, { contentCheckedAt: { not: null } }],
} satisfies Prisma.GameWhereInput;

export const isPublicGame = (game: {
  adultOnly: boolean;
  platform: Platform;
  contentCheckedAt: Date | null;
}) => !game.adultOnly && (game.platform !== 'STEAM' || game.contentCheckedAt !== null);

/** Ce qu'un profil montre de lui partout sur le site. */
export const publicUser = {
  handle: true,
  displayName: true,
  avatarUrl: true,
  avatarMotionUrl: true,
  frame: true,
  frameMotionUrl: true,
} satisfies Prisma.UserSelect;

/** Les cartes d'un joueur : la bibliothèque les regroupe, un profil les range par date. */
export const cardSelect = {
  unlockedCount: true,
  totalCount: true,
  completion: true,
  platinum: true,
  lastUnlockedAt: true,
  game: {
    select: {
      id: true,
      name: true,
      slug: true,
      platform: true,
      console: true,
      coverUrl: true,
      headerUrl: true,
      totalAchievements: true,
      familyKey: true,
      tier: true,
    },
  },
} satisfies Prisma.UserGameSelect;

/** Position sur l'échelle : une carte Or à 58 % de son exemplaire suivant vaut 3,58. */
export const tierProgress = (card: LibraryCard) =>
  card.tier
    ? card.tier * 10 + card.copies + (card.next?.completion ?? 0) / 100
    : card.progress.completion / 100;

/** La classe de rareté d'un succès, selon son taux mondial (voir `#lib/score`). */
const rarityClass = (rarity: Prisma.Sql) => Prisma.sql`CASE
  WHEN ${rarity} IS NULL OR ${rarity} <= 0 THEN 'uncommon'
  WHEN ${rarity} > 50 THEN 'common'
  WHEN ${rarity} >= 20 THEN 'uncommon'
  WHEN ${rarity} >= 5 THEN 'rare'
  ELSE 'epic'
END`;

/** Les points que rapporte un succès, selon son taux mondial : le barème de `#lib/score`. */
export const achievementPoints = (rarity: Prisma.Sql) =>
  Prisma.sql`CASE ${rarityClass(rarity)} ${Prisma.join(
    RARITY_CLASSES.map(
      (rarityClass) => Prisma.sql`WHEN ${rarityClass} THEN ${ACHIEVEMENT_POINTS[rarityClass]}::int`,
    ),
    ' ',
  )} END`;

/** Combien de jeux illustrent un score. */
const BEST_GAMES = 3;

/**
 * CTE `scores` : par joueur, ses cartes par niveau, son score et de quoi le détailler. Dans
 * chaque jeu, les succès rapportent selon leur rareté, puis le palier atteint s'ajoute en bonus
 * du même pourcentage : 25 % du jeu → +25 %, 50 % → +50 %, 100 % → points doublés. Finir un jeu
 * paie, sans écraser ceux qui avancent partout. Chaque version d'un jeu possédé sur plusieurs
 * plateformes rapporte ses propres points : refaire un jeu ailleurs est un exploit de plus. Les
 * cartes, elles, comptent une fois par jeu ; un jeu caché par le joueur ne compte pas.
 * `scope` filtre les joueurs dès la lecture des succès, la partie la plus coûteuse.
 */
export const playerScores = (scope: (userId: Prisma.Sql) => Prisma.Sql) => {
  const classes = RARITY_CLASSES.map(
    (rarity) => Prisma.sql`count(*) FILTER (WHERE class = ${rarity}) AS ${Prisma.raw(rarity)}`,
  );
  const steps = COMPLETION_STEPS.map(
    (_, index) => Prisma.sql`
      count(*) FILTER (WHERE step = ${index + 1}::int AND points > 0) AS ${Prisma.raw(`s${index + 1}`)},
      sum(total - points) FILTER (WHERE step = ${index + 1}::int) AS ${Prisma.raw(`b${index + 1}`)}`,
  );
  const stepColumns = COMPLETION_STEPS.flatMap((_, index) => [`s${index + 1}`, `b${index + 1}`]);
  return Prisma.sql`
  unlocked AS (
    SELECT ua."userId", a."gameId", ${rarityClass(Prisma.sql`a."globalRarity"`)} AS class
    FROM "UserAchievement" ua
    JOIN "Achievement" a ON a.id = ua."achievementId"
    WHERE ${scope(Prisma.sql`ua."userId"`)}
  ), earned AS (
    SELECT "userId", "gameId", ${Prisma.join(classes)},
           sum(CASE class ${Prisma.join(
             RARITY_CLASSES.map(
               (rarity) => Prisma.sql`WHEN ${rarity} THEN ${ACHIEVEMENT_POINTS[rarity]}::int`,
             ),
             ' ',
           )} END) AS points
    FROM unlocked
    GROUP BY 1, 2
  ), versions AS (
    SELECT ug."userId", ug."gameId", COALESCE(g."familyKey", g.id) AS family,
           max(COALESCE(g.tier, 1)) FILTER (WHERE ug.completion >= 100)
             OVER (PARTITION BY ug."userId", COALESCE(g."familyKey", g.id)) AS tier,
           floor(LEAST(GREATEST(ug.completion, 0), 100) / ${COMPLETION_STEP}::int) AS step,
           COALESCE(e.common, 0) AS common, COALESCE(e.uncommon, 0) AS uncommon,
           COALESCE(e.rare, 0) AS rare, COALESCE(e.epic, 0) AS epic,
           COALESCE(e.points, 0) AS points,
           floor(COALESCE(e.points, 0)
             * (1 + floor(LEAST(GREATEST(ug.completion, 0), 100) / ${COMPLETION_STEP}::int)
               * ${COMPLETION_STEP}::int / 100.0)) AS total
    FROM "UserGame" ug
    JOIN "Game" g ON g.id = ug."gameId"
    LEFT JOIN earned e ON e."userId" = ug."userId" AND e."gameId" = ug."gameId"
    WHERE NOT ug.hidden AND ${scope(Prisma.sql`ug."userId"`)}
  ), families AS (
    -- Un jeu par ligne : sa meilleure carte, ses versions additionnées, et la version qui
    -- rapporte le plus pour le nommer.
    SELECT "userId", family, max(tier) AS tier, sum(total) AS total,
           (array_agg("gameId" ORDER BY total DESC, step DESC))[1] AS "gameId"
    FROM versions
    GROUP BY 1, 2
  ), best AS (
    -- Les jeux qui rapportent le plus, pour illustrer le score ; un jeu adulte ou pas encore
    -- vérifié compte, mais ne s'affiche pas.
    SELECT f."userId", json_agg(
             json_build_object('name', g.name, 'slug', g.slug, 'points', f.total)
             ORDER BY f.total DESC, g.name
           ) FILTER (WHERE f.rank <= ${BEST_GAMES}::int) AS best
    FROM (
      SELECT f.*, row_number() OVER (PARTITION BY f."userId" ORDER BY f.total DESC) AS rank
      FROM families f
      JOIN "Game" g ON g.id = f."gameId"
      WHERE f.total > 0 AND NOT g."adultOnly"
        AND (g.platform <> 'STEAM' OR g."contentCheckedAt" IS NOT NULL)
    ) f
    JOIN "Game" g ON g.id = f."gameId"
    GROUP BY f."userId"
  ), cards AS (
    SELECT "userId",
           count(*) FILTER (WHERE tier = 1) AS t1,
           count(*) FILTER (WHERE tier = 2) AS t2,
           count(*) FILTER (WHERE tier = 3) AS t3,
           count(*) FILTER (WHERE tier = 4) AS t4,
           count(*) FILTER (WHERE tier = 5) AS t5,
           count(*) FILTER (WHERE tier = 6) AS t6
    FROM families
    GROUP BY "userId"
  ), totals AS (
    SELECT "userId",
           sum(common) AS common, sum(uncommon) AS uncommon, sum(rare) AS rare, sum(epic) AS epic,
           ${Prisma.join(steps)},
           sum(total)::bigint AS score
    FROM versions
    GROUP BY "userId"
  ), scores AS (
    SELECT c.*, t.common, t.uncommon, t.rare, t.epic,
           ${Prisma.raw(stepColumns.map((column) => `t.${column}`).join(', '))},
           t.score, b.best
    FROM cards c JOIN totals t USING ("userId") LEFT JOIN best b USING ("userId")
  )`;
};

/** Les colonnes de `scores` qui détaillent le score, à relire avec `scoreBreakdown`. */
export const breakdownColumns = (alias: string) =>
  Prisma.raw(
    [...RARITY_CLASSES, 's1', 's2', 's3', 's4', 'b1', 'b2', 'b3', 'b4', 'best']
      .map((column) => `${alias}.${column}`)
      .join(', '),
  );

export type BreakdownRow = Record<
  RarityClass | `s${1 | 2 | 3 | 4}` | `b${1 | 2 | 3 | 4}` | 'best',
  unknown
>;

/** Le détail lu par `breakdownColumns` ; un joueur sans ligne n'a rien gagné. */
export const scoreBreakdown = (row?: Partial<BreakdownRow>): ScoreBreakdown => ({
  achievements: Object.fromEntries(
    RARITY_CLASSES.map((rarity) => [rarity, Number(row?.[rarity] ?? 0)]),
  ) as ScoreBreakdown['achievements'],
  steps: COMPLETION_STEPS.map((percent, index) => ({
    percent,
    games: Number(row?.[`s${index + 1}` as keyof BreakdownRow] ?? 0),
    bonus: Number(row?.[`b${index + 1}` as keyof BreakdownRow] ?? 0),
  })),
  best: ((row?.best as ScoredGame[] | null) ?? []).map((game) => ({
    ...game,
    points: Number(game.points),
  })),
});

export type TierCounts = Record<'t1' | 't2' | 't3' | 't4' | 't5' | 't6', bigint>;

/** Nombre de cartes par niveau, du Bronze au Légendaire. */
export const tierCounts = (row?: TierCounts) =>
  TIERS.map((tier) => Number(row?.[`t${tier}` as keyof TierCounts] ?? 0));
