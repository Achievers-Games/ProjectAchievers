/** Façade publique Steam : lectures API, catalogue, entretien des schémas et import du joueur. */
export { syncSteam } from './steam-import';
export { unchangedSince, steamPlayedAt, recentlyPlayedAt } from './steam-progress';
export { steamImages, steamAppInfo } from './steam-storefront';
export { importSteamEdition, addSteamGame } from './steam-catalog';
export { mapSchema, fetchSteamTexts, parseSteamPage } from './steam-schema';
export {
  syncSteamGroups,
  steamGroupsNow,
  fillHiddenDescriptions,
  refreshStaleSchemas,
} from './steam-schema-tasks';
export {
  fetchLibrary,
  fetchOwnedApps,
  fetchRecentGames,
  steamPrivacy,
  steamVisibility,
  fetchTopAchievements,
  fetchTopGame,
  achievementCounts,
  fetchUnlocks,
  fetchUnlockList,
  type OwnedGame,
  type SteamPrivacy,
  type TopAchievement,
  type TopGame,
} from './steam-http';
