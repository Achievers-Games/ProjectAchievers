import { Prisma, type Platform } from '#prisma';
import { db } from './db';
import { moveGameFamilies } from './card-rarity';

/** Mentions commerciales : elles ne changent pas le jeu, seulement son emballage. */
const EDITIONS =
  /\b(remastered|remaster|enhanced|definitive|complete|ultimate|deluxe|goty|game of the year|digital|directors cut|edition|ps[345]|vita)\b/g;

/**
 * Clé commune aux versions d'un même jeu : Steam et PSN n'ont aucun identifiant partagé.
 * Des titres identiques peuvent désigner deux jeux : la modération corrige ces cas.
 */
export function familyKey(name: string): string {
  const title = name
    .replace(/[®™©]/g, '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/['’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');
  return title.replace(EDITIONS, ' ').replace(/\s+/g, ' ').trim() || title.trim();
}

/** Renseigne les jeux qui n'ont pas encore de famille. */
export async function fillFamilies() {
  const games = await db.game.findMany({
    where: { familyKey: null },
    select: { id: true, name: true },
  });
  for (const game of games) {
    await moveGameFamilies([game.id], { familyKey: familyKey(game.name) });
  }
}

/**
 * Des jeux au même titre qu'un autre, rangés dans leur propre famille. Vérifié pour chacun : date
 * de sortie et succès sans rien de commun.
 */
export const KNOWN_FAMILIES: {
  platform: Platform;
  platformGameId: string;
  familyKey: string;
  /** Le titre actuel de la boutique, quand il lève lui-même l'ambiguïté. */
  name?: string;
}[] = [
  // Lords of the Fallen de 2014, renommé par Steam ; celui de 2023 garde le titre seul.
  {
    platform: 'STEAM',
    platformGameId: '265300',
    familyKey: 'lords of the fallen 2014',
    name: 'Lords Of The Fallen™ 2014',
  },
  { platform: 'PSN', platformGameId: 'NPWR06777_00', familyKey: 'lords of the fallen 2014' },
];

/** Range les jeux de `KNOWN_FAMILIES` ; un choix de la modération passe avant. Renvoie leur nombre. */
export async function applyKnownFamilies() {
  let moved = 0;
  for (const { platform, platformGameId, familyKey: key, name } of KNOWN_FAMILIES) {
    const game = await db.game.findFirst({
      where: { platform, platformGameId, familyLocked: false },
      select: { id: true },
    });
    if (!game) continue;
    if (name) await db.game.update({ where: { id: game.id }, data: { name } });
    await moveGameFamilies([game.id], { familyKey: key, familyLocked: true, familyMatched: false });
    moved += 1;
  }
  return moved;
}
/** En dessous, une liste identique peut n'être qu'une coïncidence (« Victoire », « Tutoriel »). */
const MIN_SHARED = 5;

/** L'état du catalogue au dernier passage qui n'a rien eu à déplacer. */
let matchedCatalog: string | null = null;

/**
 * La signature de la liste de succès de chaque jeu. La calculer relit tous les succès du site
 * (235 000 noms passés à une expression régulière, 9 s sur le NAS) : seuls les jeux modifiés
 * depuis le passage précédent sont relus, et tout le catalogue de temps en temps par sécurité.
 */
const signatures = new Map<string, { signature: string; size: number }>();
let signedSince: Date | null = null;
let fullAt = 0;
const FULL_EVERY = 6 * 3_600_000;
/** Une écriture en cours au moment de la lecture garde une date un peu plus ancienne. */
const MARGIN = 60_000;

async function refreshSignatures() {
  const now = Date.now();
  const full = signedSince === null || now - fullAt >= FULL_EVERY;
  const since = full ? null : signedSince;
  const changed = since
    ? Prisma.sql`AND "gameId" IN (SELECT id FROM "Game" WHERE "updatedAt" >= ${since})`
    : Prisma.empty;
  const rows = await db.$queryRaw<{ gameId: string; signature: string; size: bigint }[]>`
    WITH names AS (
      SELECT DISTINCT "gameId", lower(regexp_replace(name, '[^[:alnum:]]', '', 'g')) AS n
      FROM "Achievement" WHERE "trophyType" <> 'PLATINUM' ${changed}
    )
    SELECT "gameId", md5(string_agg(n, '|' ORDER BY n)) AS signature, count(*) AS size
    FROM names WHERE n <> '' GROUP BY "gameId"`;
  if (full) {
    signatures.clear();
    fullAt = now;
  } else if (since) {
    // Un jeu modifié qui n'a plus aucun succès comparable perd sa signature.
    const touched = await db.game.findMany({
      where: { updatedAt: { gte: since } },
      select: { id: true },
    });
    for (const { id } of touched) signatures.delete(id);
  }
  for (const row of rows) {
    signatures.set(row.gameId, { signature: row.signature, size: Number(row.size) });
  }
  signedSince = new Date(now - MARGIN);
}

/** Pour les tests : tout relire au prochain passage. */
export function resetFamilySignatures() {
  signatures.clear();
  signedSince = null;
  matchedCatalog = null;
}

interface ListRow {
  id: string;
  name: string;
  platform: Platform;
  familyKey: string | null;
  familyMatched: boolean;
  signature: string | null;
}

/**
 * Réunit les jeux dont les listes de succès sont identiques, même si leurs noms diffèrent :
 * même jeu sur deux plateformes, ou réédition sur la même. Le trophée Platine, propre au PSN,
 * ne compte pas. Une liste qui cesse d'être identique rend au jeu la famille de son nom.
 * Renvoie le nombre de jeux déplacés.
 */
export async function matchFamilies() {
  // La comparaison n'a rien à faire tant que le catalogue n'a pas bougé.
  // Toute création, tout renommage et tout import de succès modifient une ligne de `Game`.
  const [state] = await db.$queryRaw<{ games: bigint; changed: Date | null }[]>`
    SELECT count(*) AS games, max("updatedAt") AS changed FROM "Game"`;
  const catalog = `${state?.games ?? 0}:${state?.changed?.getTime() ?? 0}`;
  if (catalog === matchedCatalog) return 0;

  await refreshSignatures();
  const games = await db.game.findMany({
    where: { familyLocked: false },
    select: { id: true, name: true, platform: true, familyKey: true, familyMatched: true },
  });
  const rows: ListRow[] = games.flatMap((game) => {
    const list = signatures.get(game.id);
    const shared = list !== undefined && list.size >= MIN_SHARED;
    if (!game.familyMatched && !shared) return [];
    return [{ ...game, signature: shared ? list.signature : null }];
  });

  const targets = new Map<string, string>();
  for (const group of Map.groupBy(rows, (row) => row.signature).values()) {
    if (group[0]?.signature === null || group.length < 2) continue;
    // Une ancre stable d'un passage à l'autre : la famille de son propre nom, Steam d'abord.
    const rank = (row: ListRow) => (row.familyMatched ? 2 : 0) + (row.platform === 'STEAM' ? 0 : 1);
    const anchor = group.toSorted((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))[0]!;
    const key = anchor.familyKey ?? familyKey(anchor.name);
    for (const row of group) targets.set(row.id, key);
  }

  let moved = 0;
  // Un passage sans déplacement laisse le catalogue tel qu'il a été lu : le suivant peut s'en passer.
  matchedCatalog = catalog;
  for (const row of rows) {
    const target = targets.get(row.id);
    const data = target
      ? { familyKey: target, familyMatched: target !== familyKey(row.name) }
      : { familyKey: familyKey(row.name), familyMatched: false };
    if (data.familyKey === row.familyKey && data.familyMatched === row.familyMatched) continue;
    await moveGameFamilies([row.id], data);
    moved += 1;
  }
  // Un déplacement peut en permettre un autre : le prochain passage relit tout.
  if (moved) matchedCatalog = null;
  return moved;
}
