import { Prisma } from '#prisma';
import { db } from '../db';
import { moveGameFamilies } from '../card-rarity';

export const FAMILIES_PER_PAGE = 50;

/** Les jeux d'une famille, tels que la modération les juge. */
const gameSelect = {
  id: true,
  name: true,
  slug: true,
  platform: true,
  coverUrl: true,
  totalAchievements: true,
  familyKey: true,
  familyLocked: true,
  familyMatched: true,
} satisfies Prisma.GameSelect;

/**
 * Les familles de plusieurs jeux. « À vérifier » : au moins un jeu y a été rangé par la
 * synchronisation (titre ou liste de succès) ; « validées » : la modération a tout verrouillé.
 */
function familyFilter(validated: boolean, search: string) {
  return Prisma.sql`
    FROM "Game"
    WHERE "familyKey" IS NOT NULL
    GROUP BY "familyKey"
    HAVING count(*) > 1
      AND bool_and("familyLocked") = ${validated}
      ${search ? Prisma.sql`AND bool_or(name ILIKE ${`%${search}%`})` : Prisma.empty}`;
}

async function familyCount(validated: boolean, search: string) {
  const [row] = await db.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count FROM (SELECT 1 ${familyFilter(validated, search)}) AS f`;
  return row?.count ?? 0;
}

/** Une page de familles à vérifier ou déjà validées, avec les compteurs des deux onglets. */
export async function familyPage(validated: boolean, search: string, page: number) {
  const [pending, done, keys] = await Promise.all([
    familyCount(false, search),
    familyCount(true, search),
    db.$queryRaw<{ familyKey: string }[]>`
      SELECT "familyKey" ${familyFilter(validated, search)}
      ORDER BY "familyKey"
      LIMIT ${FAMILIES_PER_PAGE} OFFSET ${(page - 1) * FAMILIES_PER_PAGE}`,
  ]);
  const games = await db.game.findMany({
    where: { familyKey: { in: keys.map((row) => row.familyKey) } },
    orderBy: [{ platform: 'asc' }, { name: 'asc' }],
    select: gameSelect,
  });

  return {
    counts: { pending, done },
    pages: Math.max(1, Math.ceil((validated ? done : pending) / FAMILIES_PER_PAGE)),
    families: keys.map(({ familyKey }) => {
      const members = games.filter((game) => game.familyKey === familyKey);
      return {
        key: familyKey,
        // Une liste de succès identique est un signal plus sûr qu'un titre proche.
        reason: members.some((game) => game.familyMatched) ? ('list' as const) : ('title' as const),
        games: members,
      };
    }),
  };
}

/** La famille est juste : la synchronisation n'y touchera plus. */
export async function confirmFamily(familyKey: string) {
  await db.game.updateMany({ where: { familyKey }, data: { familyLocked: true } });
}

/** Sort un jeu de sa famille, pour de bon. */
export async function separateGame(id: string) {
  await moveGameFamilies([id], { familyKey: `seul-${id}`, familyLocked: true });
}

/**
 * Range un jeu dans une famille existante, ou réunit deux jeux encore seuls. Faux si l'un des
 * deux jeux manque ou s'il s'agit du même.
 */
export async function joinGames(firstId: string, secondId: string) {
  const [first, second] = await Promise.all(
    [firstId, secondId].map((id) =>
      db.game.findUnique({ where: { id }, select: { id: true, familyKey: true } }),
    ),
  );
  if (!first || !second || first.id === second.id) return false;
  const familyKey = first.familyKey ?? first.id;
  await moveGameFamilies([first.id, second.id], { familyKey, familyLocked: true });
  return true;
}

/** Les jeux à proposer pendant la saisie : tout le catalogue, jeux pour adultes compris. */
export function searchFamilyGames(q: string) {
  return db.game.findMany({
    where: { OR: [{ name: { contains: q, mode: 'insensitive' } }, { slug: q }] },
    orderBy: [{ name: 'asc' }, { platform: 'asc' }],
    take: 10,
    select: { id: true, name: true, platform: true, coverUrl: true },
  });
}
