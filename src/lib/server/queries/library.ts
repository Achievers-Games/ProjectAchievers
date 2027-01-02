import { Prisma, type Platform } from '#prisma';
import { db } from '../db';
import { publicCache } from '../public-cache';
import { groupLibrary, type LibraryCard } from '../library';
import { libraryPage } from './library-page';
import { PAGE_SIZE, cardSelect, tierProgress, visibleGames } from './shared';
import { matchesGameName } from './game-name';
import { ratedGames, type Difficulty } from '../reviews';

/**
 * - `termines` : au moins une version à 100 %, la carte est obtenue ;
 * - `restants` : il reste une version commencée à finir ;
 * - `saison` : les jeux qui rapportent des points cette saison ;
 * - `caches` : les jeux cachés par le joueur, et seulement eux ;
 * - `non-possedes` : les jeux du site dont le joueur n'a aucune version, à acheter.
 */
export type GameStatus = 'termines' | 'restants' | 'saison' | 'caches' | 'non-possedes';

/**
 * Où acheter le jeu : sa page Steam, sinon une recherche dans la boutique de la console.
 * Les autres plateformes (RetroAchievements, Battle.net) n'ont pas de boutique à pointer.
 */
export function storeUrl(game: { platform: Platform; platformGameId: string; name: string }) {
  const name = encodeURIComponent(game.name);
  if (game.platform === 'STEAM') return `https://store.steampowered.com/app/${game.platformGameId}`;
  if (game.platform === 'PSN') return `https://store.playstation.com/search/${name}`;
  if (game.platform === 'XBOX') return `https://www.xbox.com/search?q=${name}`;
  return null;
}

/**
 * Les jeux qu'un joueur n'a sous aucune forme : ni cette version, ni une autre de la même
 * famille. Un jeu sans succès ne donne pas de carte : il n'a rien à faire ici.
 */
async function notOwned(ownerId: string): Promise<Prisma.GameWhereInput[]> {
  const owned = await db.userGame.findMany({
    where: { userId: ownerId, game: { familyKey: { not: null } } },
    distinct: ['gameId'],
    select: { game: { select: { familyKey: true } } },
  });
  const families = [...new Set(owned.map((row) => row.game.familyKey as string))];
  return [
    { players: { none: { userId: ownerId } } },
    { totalAchievements: { gt: 0 } },
    ...(families.length ? [{ OR: [{ familyKey: null }, { familyKey: { notIn: families } }] }] : []),
  ];
}

interface GameFilters {
  q?: string;
  platform?: Platform;
  /** Des consoles précises de la plateforme : PS4, ou One et Series pour Xbox. */
  consoles?: string[];
  sort: 'nom' | 'recent' | 'progression' | 'succes' | 'rarete' | 'note' | 'difficulte';
  direction?: 'asc' | 'desc';
  page: number;
  ownerId?: string;
  /** Avec `ownerId` : où en est le joueur sur le jeu. */
  status?: GameStatus;
  /** Rareté du jeu : la carte qu'il donne, obtenue ou non. */
  tier?: number;
  /** Difficulté moyenne donnée par les avis ; un jeu sans avis n'en a pas. */
  difficulty?: Difficulty;
  showAdult?: boolean;
  /** Tirer des jeux jamais finis au lieu de lire une page (`drawGame`). */
  draw?: boolean;
}

const onConsoles = (names: string[]): Prisma.GameWhereInput => ({
  OR: names.map((name) => ({ console: { contains: name } })),
});

/**
 * Bibliothèque d'un joueur : les versions d'un même jeu forment une seule carte. Une plateforme
 * choisie ne garde que les siennes : la carte montre cette version et son avancement.
 */
async function listLibrary(
  filters: GameFilters,
  ownerId: string,
  where: Prisma.GameWhereInput,
  viewerId: string | null,
  recordTiming?: (metric: string, duration: number) => void,
) {
  const pageStart = performance.now();
  const page = await libraryPage(filters, ownerId, viewerId);
  recordTiming?.('library_page', performance.now() - pageStart);
  if (!page.entries.length) return { games: [], total: page.total };
  const families = page.entries.map((entry) => entry.family);
  const cardsStart = performance.now();
  const rows = await db.userGame.findMany({
    where: {
      userId: ownerId,
      hidden: filters.status === 'caches',
      game: {
        AND: [
          where,
          filters.platform ? { platform: filters.platform } : {},
          filters.consoles ? onConsoles(filters.consoles) : {},
          { OR: [{ familyKey: { in: families } }, { familyKey: null, id: { in: families } }] },
        ],
      },
    },
    orderBy: { game: { slug: 'asc' } },
    select: cardSelect,
  });
  recordTiming?.('library_cards', performance.now() - cardsStart);
  const cards = groupLibrary(rows);
  const byFamily = new Map(rows.map((row) => [row.game.slug, row.game.familyKey ?? row.game.id]));
  const grouped = new Map(cards.map((card) => [byFamily.get(card.slug), card]));
  return {
    games: page.entries.flatMap((entry) => {
      const card = grouped.get(entry.family);
      return card
        ? [
            {
              ...card,
              family: entry.family,
              seasonEligible: entry.seasonEligible,
              store: null,
              updatedAt: null,
            },
          ]
        : [];
    }),
    total: page.total,
  };
}

export async function listGames(
  filters: GameFilters,
  viewerId: string | null,
  recordTiming?: (metric: string, duration: number) => void,
) {
  const where: Prisma.GameWhereInput = visibleGames(filters.showAdult);
  const shopping = filters.status === 'non-possedes' && filters.ownerId;
  if (filters.ownerId && !shopping) {
    return listLibrary(filters, filters.ownerId, where, viewerId, recordTiming);
  }
  if (filters.q) {
    const matches = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Game" WHERE ${matchesGameName(Prisma.sql`name`, filters.q)}`;
    where.id = { in: matches.map(({ id }) => id) };
  }
  if (filters.platform) where.platform = filters.platform;
  const byReview = filters.sort === 'note' || filters.sort === 'difficulte';
  const and: Prisma.GameWhereInput[] = shopping ? await notOwned(filters.ownerId as string) : [];
  // Un jeu pas encore classé compte comme Bronze, comme sur sa carte.
  if (filters.tier)
    and.push(filters.tier === 1 ? { OR: [{ tier: 1 }, { tier: null }] } : { tier: filters.tier });
  if (filters.consoles) and.push(onConsoles(filters.consoles));
  const rated =
    byReview || filters.difficulty
      ? await ratedGames({
          sort: filters.sort === 'difficulte' ? 'difficulte' : 'note',
          direction: filters.direction ?? 'desc',
          difficulty: filters.difficulty,
        })
      : [];
  if (filters.difficulty) and.push({ id: { in: rated } });
  if (and.length) where.AND = and;

  // L'identifiant départage les égalités : sans lui, un jeu pourrait passer d'une page à l'autre.
  const direction = filters.direction ?? (filters.sort === 'nom' ? 'asc' : 'desc');
  const orderBy: Prisma.GameOrderByWithRelationInput[] = [
    filters.sort === 'succes'
      ? { totalAchievements: direction }
      : filters.sort === 'recent'
        ? { updatedAt: direction }
        : filters.sort === 'rarete'
          ? { tier: { sort: direction, nulls: 'last' } }
          : { name: (!byReview && filters.direction) || 'asc' },
    { id: 'asc' },
  ];

  const page: Awaited<ReturnType<typeof reviewPage>> = byReview
    ? await reviewPage(where, orderBy, rated, filters.page)
    : { where, take: PAGE_SIZE, skip: (filters.page - 1) * PAGE_SIZE };
  const [found, total] = await Promise.all([
    db.game.findMany({
      ...page,
      orderBy,
      select: {
        id: true,
        name: true,
        slug: true,
        platform: true,
        console: true,
        coverUrl: true,
        headerUrl: true,
        heroUrl: true,
        totalAchievements: true,
        tier: true,
        platformGameId: true,
        updatedAt: true,
      },
    }),
    db.game.count({ where }),
  ]);
  const rank = new Map(rated.map((id, index) => [id, index]));
  const games = byReview
    ? found.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || 0)
    : found;
  const items = await withProgress(games, viewerId);
  return {
    games: items.map(({ platformGameId, ...game }) => ({
      ...game,
      family: null,
      store: shopping ? storeUrl({ ...game, platformGameId }) : null,
      versions: [],
      tier: game.tier ?? 1,
      target: game.tier ?? 1,
      copies: 1,
      next: null,
      seasonEligible: false,
    })),
    total,
  };
}

/**
 * Un jeu de la bibliothèque à finir, au hasard parmi ceux que gardent les filtres. Le site ne sait
 * pas qu'un succès est devenu impossible : un succès que personne au monde n'a, dans un jeu dont les
 * autres ont un taux, en est le meilleur signe. Ces jeux, et `except` (celui qui vient de sortir),
 * ne sortent que s'il n'y a rien d'autre.
 */
export async function drawGame(
  filters: Omit<GameFilters, 'sort' | 'page' | 'draw'> & { ownerId: string },
  except?: string,
) {
  const { games } = await listGames(
    { ...filters, sort: 'nom', page: 1, draw: true },
    filters.ownerId,
  );
  const stuck = await db.$queryRaw<{ gameId: string }[]>`
    SELECT a."gameId"
    FROM "Achievement" a
    LEFT JOIN "UserAchievement" ua ON ua."achievementId" = a.id AND ua."userId" = ${filters.ownerId}
    WHERE a."gameId" = ANY(${games.map((game) => game.id)}::text[])
    GROUP BY a."gameId"
    HAVING max(a."globalRarity") > 0
      AND bool_or(a."globalRarity" <= 0 AND ua."achievementId" IS NULL)`;
  const avoided = new Set(stuck.map(({ gameId }) => gameId));
  const others = games.filter((game) => game.id !== except);
  return others.find((game) => !avoided.has(game.id)) ?? others[0] ?? games[0] ?? null;
}

/**
 * Une page du catalogue rangé par avis : les jeux notés dans leur ordre, puis tous les autres.
 * Les jeux notés sont peu nombreux, leurs identifiants tiennent en mémoire.
 */
async function reviewPage(
  where: Prisma.GameWhereInput,
  orderBy: Prisma.GameOrderByWithRelationInput[],
  rated: string[],
  page: number,
): Promise<{ where: Prisma.GameWhereInput; take?: number; skip?: number }> {
  const matching = await db.game.findMany({
    where: { AND: [where, { id: { in: rated } }] },
    select: { id: true },
  });
  const kept = new Set(matching.map(({ id }) => id));
  const start = (page - 1) * PAGE_SIZE;
  const ids = rated.filter((id) => kept.has(id)).slice(start, start + PAGE_SIZE);
  if (ids.length < PAGE_SIZE) {
    const others = await db.game.findMany({
      where: { AND: [where, { id: { notIn: rated } }] },
      orderBy,
      take: PAGE_SIZE - ids.length,
      skip: Math.max(0, start - kept.size),
      select: { id: true },
    });
    ids.push(...others.map(({ id }) => id));
  }
  return { where: { id: { in: ids } } };
}

async function withProgress<T extends { id: string }>(games: T[], viewerId: string | null) {
  if (!viewerId) return games.map((game) => ({ ...game, progress: null }));
  const rows = await db.userGame.findMany({
    where: { userId: viewerId, gameId: { in: games.map((g) => g.id) } },
    select: { gameId: true, unlockedCount: true, completion: true, platinum: true },
  });
  const byGame = new Map(rows.map((r) => [r.gameId, r]));
  return games.map((game) => ({ ...game, progress: byGame.get(game.id) ?? null }));
}

export type GameListItem = Awaited<ReturnType<typeof listGames>>['games'][number];

/** Huit jeux publics pour l'accueil, sans charger une page de 36 jeux ni compter le catalogue. */
export const homePopularGames = () =>
  publicCache.read('home:popular', async () => {
    const games = await db.game.findMany({
      where: { adultOnly: false },
      orderBy: [{ totalAchievements: 'desc' }, { id: 'asc' }],
      take: 8,
      select: {
        id: true,
        name: true,
        slug: true,
        platform: true,
        console: true,
        coverUrl: true,
        headerUrl: true,
        totalAchievements: true,
        tier: true,
      },
    });
    return games.map((game) => ({
      ...game,
      progress: null,
      versions: [],
      tier: game.tier ?? 1,
      target: game.tier ?? 1,
      copies: 1,
      next: null,
      seasonEligible: false,
    }));
  });

/**
 * Les cartes obtenues par le joueur, les plus avancées d'abord.
 * Les versions inachevées restent lues : elles disent où en est le niveau suivant.
 */
export async function userCards(userId: string, showAdult = false) {
  return bestCards(await visibleLibrary(userId, showAdult));
}

export async function visibleLibrary(userId: string, showAdult: boolean) {
  const rows = await db.userGame.findMany({
    where: { userId, hidden: false, game: visibleGames(showAdult) },
    // Le slug départage les dates égales : sans lui, deux versions au même instant s'ordonnaient
    // au hasard de la base, et la page changeait sans qu'on ait rien touché.
    orderBy: [{ lastUnlockedAt: { sort: 'desc', nulls: 'last' } }, { game: { slug: 'asc' } }],
    select: cardSelect,
  });
  return groupLibrary(rows);
}

interface ProfileRow {
  unlockedCount: number;
  completion: number;
  platinum: boolean;
  lastUnlockedAt: Date | null;
  id: string;
  name: string;
  slug: string;
  platform: Platform;
  console: string | null;
  coverUrl: string | null;
  headerUrl: string | null;
  totalAchievements: number;
  familyKey: string | null;
  tier: number | null;
}

/**
 * Les seules cartes qu'une page de profil affiche : la vitrine et les 24 plus récentes.
 * Seules les familles dont une version est terminée peuvent donner une carte (`tier > 0`), et les
 * cartes récentes se lisent dans le même ordre que la bibliothèque entière. Lire tout pour n'en
 * garder qu'une poignée coûtait 785 lignes sur une bibliothèque de production.
 */
export async function profileCards(userId: string, showAdult: boolean) {
  // Exactement `visibleGames(showAdult)` : l'adulte est masqué, le Steam non classé reste visible.
  const visible = showAdult ? Prisma.empty : Prisma.sql`AND NOT g."adultOnly"`;
  const rows = await db.$queryRaw<ProfileRow[]>`
    WITH reachable AS (
      SELECT COALESCE(g."familyKey", g.id) AS family, ug."completion",
             row_number() OVER (ORDER BY ug."lastUnlockedAt" DESC NULLS LAST, g.slug) AS place
      FROM "UserGame" ug
      JOIN "Game" g ON g.id = ug."gameId"
      WHERE ug."userId" = ${userId} AND NOT ug.hidden ${visible}
    ), kept AS (
      SELECT family FROM reachable WHERE completion >= 100
      UNION
      SELECT family FROM (
        SELECT family, min(place) AS place FROM reachable GROUP BY family ORDER BY place LIMIT 24
      ) recent
    )
    SELECT ug."unlockedCount", ug."completion", ug."platinum", ug."lastUnlockedAt",
           g.id, g.name, g.slug, g.platform, g.console, g."coverUrl", g."headerUrl",
           g."totalAchievements", g."familyKey", g.tier
    FROM "UserGame" ug
    JOIN "Game" g ON g.id = ug."gameId"
    WHERE ug."userId" = ${userId} AND NOT ug.hidden ${visible}
      AND COALESCE(g."familyKey", g.id) IN (SELECT family FROM kept)
    ORDER BY ug."lastUnlockedAt" DESC NULLS LAST, g.slug`;
  return groupLibrary(
    rows.map((row) => ({
      unlockedCount: row.unlockedCount,
      completion: row.completion,
      platinum: row.platinum,
      lastUnlockedAt: row.lastUnlockedAt,
      game: {
        id: row.id,
        name: row.name,
        slug: row.slug,
        platform: row.platform,
        console: row.console,
        coverUrl: row.coverUrl,
        headerUrl: row.headerUrl,
        totalAchievements: row.totalAchievements,
        familyKey: row.familyKey,
        tier: row.tier,
      },
    })),
  );
}

export const bestCards = (library: LibraryCard[]) =>
  library.filter((card) => card.tier > 0).sort((a, b) => tierProgress(b) - tierProgress(a));

/** Retrouve les cartes choisies : une carte réunit toutes les versions d'un jeu. */
export const chosenCards = (cards: LibraryCard[], slugs: string[]) => [
  ...new Set(
    slugs.flatMap(
      (slug) => cards.find((card) => card.versions.some((version) => version.slug === slug)) ?? [],
    ),
  ),
];
