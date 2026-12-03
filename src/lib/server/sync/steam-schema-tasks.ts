import { baseLocale } from '#lib/paraglide/runtime';
import { logger } from '#lib/logger';
import { db } from '../db';
import { env } from '../env';
import { KNOWN_DLC, withKnownDlc } from '../dlc-achievements';
import { SIBLING_GROUP } from '../dlc-siblings';
import { creditSplitGame } from '../shards';
import { achievementPart } from '#lib/shards';
import { saveAchievements } from './store';
import { sleep } from './errors';
import {
  fetchSchema,
  fetchSteamTexts,
  steamCommunitySchema,
  groupOf,
  SCHEMA_MAX_AGE,
} from './steam-schema';

const log = logger('Steam');

const GROUPS_PAUSE = 400;
/** Autant d'échecs de suite : Steam ne répond plus, la suite attend l'heure prochaine. */
const GROUPS_FAILURES = 3;

/** Range les succès d'un jeu Steam par groupe. Faux si Steam n'a pas répondu. */
async function readSteamGroups(game: { id: string; platformGameId: string }) {
  const appId = game.platformGameId;
  const community = await steamCommunitySchema(appId, 'french');
  if (!community && !KNOWN_DLC[appId]) return false;
  const groups = withKnownDlc(appId, community?.groups);
  const rows = await db.achievement.findMany({
    where: { gameId: game.id },
    select: { platformAchievementId: true, groupId: true },
  });
  const moved = rows.flatMap((row) => {
    const group = groupOf(appId, groups, row.platformAchievementId);
    // Un DLC repris de la version PlayStation ne revient pas au jeu de base.
    if (group?.groupId === 'default' && row.groupId?.startsWith(SIBLING_GROUP)) return [];
    return group && group.groupId !== row.groupId ? [{ ...row, group }] : [];
  });
  for (const [groupId, members] of Map.groupBy(moved, (row) => row.group.groupId)) {
    await db.achievement.updateMany({
      where: {
        gameId: game.id,
        platformAchievementId: { in: members.map((row) => row.platformAchievementId) },
      },
      data: { groupId, groupName: members[0]!.group.groupName },
    });
  }
  await db.game.update({
    where: { id: game.id },
    data: { achievementGroupsSyncedAt: new Date() },
  });
  // Le jeu vient de se séparer de ses DLC : ceux qui ont fini le jeu de base touchent leur bonus.
  if (moved.some((row) => achievementPart(row.groupId) !== achievementPart(row.group.groupId))) {
    await creditSplitGame(game.id);
  }
  return true;
}

/**
 * Range par groupe les jeux Steam qui ne l'ont jamais été, sans attendre la relecture
 * hebdomadaire de leur liste. Au hasard : un jeu que Steam refuse ne bloque pas les autres.
 * Renvoie le nombre de jeux essayés.
 */
export async function syncSteamGroups(limit = 40, pause = GROUPS_PAUSE) {
  if (!env().STEAM_API_KEY) return 0;
  const games = await db.$queryRaw<{ id: string; platformGameId: string }[]>`
    SELECT g.id, g."platformGameId" FROM "Game" g
    WHERE g.platform = 'STEAM' AND g."achievementGroupsSyncedAt" IS NULL
      AND g."totalAchievements" > 0
      AND EXISTS (SELECT 1 FROM "UserGame" ug WHERE ug."gameId" = g.id)
    ORDER BY random() LIMIT ${limit}`;
  let failures = 0;
  for (const [index, game] of games.entries()) {
    const read = await readSteamGroups(game).catch((cause: unknown) => {
      log.error(`Groupes de succès ${game.platformGameId} :`, cause);
      return false;
    });
    failures = read ? 0 : failures + 1;
    if (failures >= GROUPS_FAILURES) return index;
    await sleep(pause);
  }
  return games.length;
}

const groupsReading = new Set<string>();

/** Une fiche ouverte avant le passage de la tâche de fond : ses groupes sont lus tout de suite. */
export async function steamGroupsNow(game: { id: string; platformGameId: string }) {
  if (!env().STEAM_API_KEY || groupsReading.has(game.id)) return;
  groupsReading.add(game.id);
  try {
    await readSteamGroups(game);
  } finally {
    groupsReading.delete(game.id);
  }
}

const HIDDEN_BATCH = 60;
const HIDDEN_PAUSE = 2_000;

/** Complète les descriptions cachées encore absentes du catalogue. */
export async function fillHiddenDescriptions(limit = HIDDEN_BATCH, pause = HIDDEN_PAUSE) {
  const games = await db.$queryRaw<{ id: string; appId: string }[]>`
    SELECT g.id, g."platformGameId" AS "appId"
    FROM "Game" g
    WHERE g.platform = 'STEAM' AND EXISTS (
      SELECT 1 FROM "Achievement" a
      WHERE a."gameId" = g.id AND a.hidden AND a.description = ''
    )
    ORDER BY random()
    LIMIT ${limit}`;

  let filled = 0;
  for (const game of games) {
    const texts = await fetchSteamTexts(game.appId, baseLocale).catch(() => []);
    const descriptions = texts.filter((entry) => entry.description.trim());
    const updates = await db.$transaction(
      descriptions.map(({ platformAchievementId, description }) =>
        db.achievement.updateMany({
          where: { gameId: game.id, platformAchievementId, hidden: true, description: '' },
          data: { description },
        }),
      ),
    );
    if (updates.some(({ count }) => count > 0)) filled++;
    await sleep(pause);
  }
  return filled;
}

/**
 * Relit la liste des succès des jeux Steam qu'au moins un joueur possède, les plus anciennes
 * d'abord. Le suivi en direct ne relit que les jeux joués : sans ce passage, une extension
 * ajoutée à un vieux jeu laissait ses joueurs à 100 % sur un total faux, et sa rareté se figeait.
 * Un appel par jeu, partagé par tous ses joueurs. Renvoie le nombre de jeux relus.
 */
export async function refreshStaleSchemas(limit = 10) {
  if (!env().STEAM_API_KEY) return 0;
  const games = await db.game.findMany({
    where: {
      platform: 'STEAM',
      players: { some: {} },
      OR: [
        { schemaSyncedAt: null },
        { schemaSyncedAt: { lt: new Date(Date.now() - SCHEMA_MAX_AGE) } },
      ],
    },
    orderBy: { schemaSyncedAt: { sort: 'asc', nulls: 'first' } },
    select: { id: true, name: true, platformGameId: true },
    take: limit,
  });
  for (const game of games) {
    const schema = await fetchSchema(Number(game.platformGameId)).catch((cause: unknown) => {
      log.error(`Liste des succès de « ${game.name} » :`, cause);
      return null;
    });
    if (schema) await saveAchievements(game.id, schema);
    // Sans réponse, le jeu repasse dans une semaine : il ne bloque pas la tête de la file.
    else await db.game.update({ where: { id: game.id }, data: { schemaSyncedAt: new Date() } });
  }
  return games.length;
}
