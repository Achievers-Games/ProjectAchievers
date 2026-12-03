import { env } from '../env';
import { backgroundWork } from '../workload';
import { logger } from '#lib/logger';
import { syncGames } from './errors';
import { saveProgress, type UnlockInput } from './store';
import type { BlizzardCharacter } from '../accounts';
import type { ProviderSync, SyncContext } from './types';
import { WOW_NAME, SC2_NAME, mergeUnlocks } from './blizzard-data';
import { fetchCharacterUnlocks, fetchSc2Profiles, fetchSc2Unlocks } from './blizzard-reader';
import { refreshWowCatalog, refreshSc2Catalog, fillWowCatalog } from './blizzard-catalog';

export {
  wowUnlocks,
  sc2Unlocks,
  mergeUnlocks,
  isRealSc2Achievement,
  mapSc2Achievement,
} from './blizzard-data';
export { fetchBlizzardTexts } from './blizzard-reader';
export { fillWowCatalog } from './blizzard-catalog';

const log = logger('WoW');
const concurrency = () => env().SYNC_GAME_CONCURRENCY;

async function syncWow({ userId, account, onUnlocked }: SyncContext) {
  const characters = (account.characters ?? []) as unknown as BlizzardCharacter[];
  if (!characters.length) return null;

  const game = await refreshWowCatalog();
  const lists: UnlockInput[][] = [];
  await syncGames(
    characters,
    { platform: WOW_NAME, concurrency: concurrency(), name: (c) => c.name, report: () => {} },
    async (character) => void lists.push(await fetchCharacterUnlocks(character)),
  );
  const { gained } = await saveProgress(userId, game.id, mergeUnlocks(lists));
  if (gained > 0) onUnlocked(game, gained);
  void backgroundWork('Catalogue WoW après import', () => fillWowCatalog(), -1).catch((cause) =>
    log.error('Catalogue WoW :', cause),
  );
  return gained;
}

async function syncSc2({ userId, account, onUnlocked }: SyncContext) {
  const profiles = await fetchSc2Profiles(account.providerUserId);
  if (!profiles.length) return null;

  const game = await refreshSc2Catalog();
  const lists = await Promise.all(profiles.map(fetchSc2Unlocks));
  const { gained } = await saveProgress(userId, game.id, mergeUnlocks(lists));
  if (gained > 0) onUnlocked(game, gained);
  return gained;
}

const GAMES = [
  { name: WOW_NAME, sync: syncWow },
  { name: SC2_NAME, sync: syncSc2 },
];

export const syncBlizzard: ProviderSync = async (context) => {
  let achievements = 0;
  let skipped = 0,
    failures = 0;
  const processed = await syncGames(
    GAMES,
    {
      platform: 'Battle.net',
      concurrency: 1,
      name: (g) => g.name,
      report: context.report,
      yieldSlot: context.yieldSlot,
    },
    async ({ sync }) => {
      try {
        const gained = await sync(context);
        if (gained === null) skipped++;
        else achievements += gained;
      } catch (cause) {
        failures++;
        throw cause;
      }
    },
  );
  const games = processed - skipped;
  if (!games && failures) throw new Error("Aucun jeu Battle.net n'a pu être synchronisé");
  return { games, achievements };
};
