import { db } from '../db';
import { env } from '../env';
import { saveAchievements, saveProgress, upsertGame } from './store';
import { steamImages } from './steam-storefront';
import { fetchSchema, SCHEMA_MAX_AGE } from './steam-schema';
import type { OwnedGame } from './steam-http';

/** Ajoute le catalogue d'une édition Steam sans l'attribuer à un joueur. */
export async function importSteamEdition(appId: number, name: string) {
  if (!env().STEAM_API_KEY) return;
  const platformGameId = String(appId);
  const known = await db.game.findUnique({
    where: { platform_platformGameId: { platform: 'STEAM', platformGameId } },
    select: { id: true },
  });
  if (known) return;

  const schema = await fetchSchema(appId);
  if (!schema?.length) return;
  const game = await upsertGame({
    platform: 'STEAM',
    platformGameId,
    name,
    ...(await steamImages(appId)),
  });
  await saveAchievements(game.id, schema);
}

/**
 * Le jeu au catalogue du site, avec ses images et la liste de ses succès. `statless` : Steam dit
 * déjà que le jeu n'a pas de succès (Honkai Impact 3rd) ; il entre sans succès, sans demander
 * leur liste. La relecture hebdomadaire (`refreshStaleSchemas`) verra s'il en gagne un jour.
 */
export async function steamCatalogGame(source: OwnedGame, refreshSchema = false, statless = false) {
  const appId = String(source.appid);
  // Les images ne se cherchent qu'une fois : sinon chaque relecture coûtait un appel par jeu.
  const known = await db.game.findUnique({
    where: { platform_platformGameId: { platform: 'STEAM', platformGameId: appId } },
    select: { headerUrl: true },
  });
  const game = await upsertGame({
    platform: 'STEAM',
    platformGameId: appId,
    name: source.name,
    ...(known?.headerUrl ? {} : await steamImages(appId)),
  });

  const stale = !game.schemaSyncedAt || Date.now() - game.schemaSyncedAt.getTime() > SCHEMA_MAX_AGE;
  if (statless) {
    if (!game.schemaSyncedAt) await saveAchievements(game.id, []);
  } else if (stale || refreshSchema) {
    const schema = await fetchSchema(source.appid);
    if (schema) await saveAchievements(game.id, schema);
  }
  return game;
}

/**
 * Un jeu neuf entre au profil sans relire toute la bibliothèque : son catalogue, puis une ligne
 * vide que le suivi en direct remplit aussitôt, avec les annonces d'un succès débloqué en jouant.
 * Un jeu sans succès (`statless`) n'y apporte que son temps de jeu.
 */
export async function addSteamGame(userId: string, source: OwnedGame, statless = false) {
  const game = await steamCatalogGame(source, false, statless);
  await saveProgress(userId, game.id, [], {
    playtimeMinutes: source.playtime_forever ?? 0,
    offlinePlaytimeMinutes: source.playtime_disconnected ?? 0,
    lastPlayedAt: source.rtime_last_played ? new Date(source.rtime_last_played * 1000) : null,
    ...(statless && { achievementsCheckedAt: new Date() }),
  });
  return game;
}
