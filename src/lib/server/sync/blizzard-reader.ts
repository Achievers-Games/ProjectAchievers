import { env } from '../env';
import { blizzardGet } from '../providers/blizzard';
import type { BlizzardCharacter } from '../accounts';
import type { AchievementText } from '../achievement-texts';
import type { Locale } from '#lib/paraglide/runtime';
import { mapLimit } from './errors';
import {
  BASE_LOCALE,
  SC2_REGION,
  SC2_GAME,
  LOCALES,
  wowUnlocks,
  sc2Unlocks,
  type Texts,
  type WowEarned,
  type Sc2Earned,
  type Sc2Achievement,
} from './blizzard-data';

const STATIC = { namespace: 'static-eu' };

export async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(`Blizzard a répondu ${response.status}`);
  return (await response.json()) as T;
}

/** Les succès de guilde ne s'obtiennent pas seul : ils ne comptent pas dans le total. */
export async function fetchWowCatalog() {
  const { categories, guild_categories: guild = [] } = await readJson<{
    categories: { id: number }[];
    guild_categories?: { id: number }[];
  }>(await blizzardGet('/data/wow/achievement-category/index', STATIC));
  const excluded = new Set(guild.map((category) => category.id));
  const names = new Map<number, string>();
  await mapLimit(
    categories.filter((category) => !excluded.has(category.id)),
    env().SYNC_GAME_CONCURRENCY,
    async ({ id }) => {
      const { achievements = [] } = await readJson<{
        achievements?: { id: number; name: Texts }[];
      }>(await blizzardGet(`/data/wow/achievement-category/${id}`, STATIC));
      for (const a of achievements) names.set(a.id, a.name[BASE_LOCALE] ?? '');
    },
  );
  return names;
}

/** Un personnage inactif répond 404 : il compte pour rien, sans faire échouer les autres. */
export async function fetchCharacterUnlocks({ region, realm, name }: BlizzardCharacter) {
  const path = `/profile/wow/character/${realm}/${encodeURIComponent(name)}/achievements`;
  const response = await blizzardGet(path, { namespace: `profile-${region}` }, region);
  if (response.status === 404) return [];
  const { achievements = [] } = await readJson<{ achievements?: WowEarned[] }>(response);
  return wowUnlocks(achievements);
}

export async function fetchSc2Catalog(locale: string) {
  const { achievements = [] } = await readJson<{ achievements?: Sc2Achievement[] }>(
    await blizzardGet(`/sc2/static/profile/${SC2_REGION}`, { locale }),
  );
  return achievements;
}

/** Les textes de WoW arrivent avec chaque succès : seul StarCraft II se traduit à la demande. */
export async function fetchBlizzardTexts(gameId: string, locale: Locale) {
  if (gameId !== SC2_GAME || locale === 'fr') return [] as AchievementText[];
  return (await fetchSc2Catalog(LOCALES[locale])).map((a): AchievementText => ({
    platformAchievementId: a.id,
    name: a.title,
    description: a.description ?? '',
  }));
}

export async function fetchWowDetail(id: string) {
  const [detail, media] = await Promise.all([
    blizzardGet(`/data/wow/achievement/${id}`, STATIC).then((response) =>
      readJson<{ name: Texts; description?: Texts; points?: number }>(response),
    ),
    blizzardGet(`/data/wow/media/achievement/${id}`, STATIC).then((response) =>
      readJson<{ assets?: { key: string; value: string }[] }>(response),
    ),
  ]);
  return { detail, media };
}
export async function fetchSc2Profiles(accountId: string) {
  const profiles = await readJson<{ regionId: number; realmId: number; profileId: string }[]>(
    await blizzardGet(`/sc2/player/${accountId}`),
  );
  if (!Array.isArray(profiles)) throw new Error('StarCraft II : liste de profils indisponible');
  return profiles;
}
export async function fetchSc2Unlocks({
  regionId,
  realmId,
  profileId,
}: {
  regionId: number;
  realmId: number;
  profileId: string;
}) {
  const response = await blizzardGet(`/sc2/profile/${regionId}/${realmId}/${profileId}`);
  if (response.status === 404) return [];
  const { earnedAchievements = [] } = await readJson<{ earnedAchievements?: Sc2Earned[] }>(
    response,
  );
  return sc2Unlocks(earnedAchievements);
}
