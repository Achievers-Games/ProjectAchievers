import { db } from '../db';
import { env } from '../env';
import { logger } from '#lib/logger';
import { refreshSharedTier } from '../card-rarity';
import { mapLimit } from './errors';
import { upsertGame, saveAchievements } from './store';
import { fetchWowCatalog, fetchWowDetail, fetchSc2Catalog } from './blizzard-reader';
import {
  WOW_GAME,
  SC2_GAME,
  WOW_NAME,
  SC2_NAME,
  WOW_IMAGE,
  SC2_IMAGE,
  BASE_LOCALE,
  LOCALES,
  CATALOG_MAX_AGE,
  isRealSc2Achievement,
  mapSc2Achievement,
} from './blizzard-data';

const log = logger('WoW');
const concurrency = () => env().SYNC_GAME_CONCURRENCY;

/** Les noms d'abord, en une fois ; description et icône demandent une requête par succès. */
export async function refreshWowCatalog() {
  const game = await upsertGame({
    platform: 'BLIZZARD',
    platformGameId: WOW_GAME,
    name: WOW_NAME,
    coverUrl: WOW_IMAGE,
    headerUrl: WOW_IMAGE,
  });
  if (game.schemaSyncedAt && Date.now() - game.schemaSyncedAt.getTime() < CATALOG_MAX_AGE) {
    return game;
  }
  const names = await fetchWowCatalog();
  if (!names.size) throw new Error('WoW : catalogue de succès indisponible');
  await db.achievement.createMany({
    data: [...names].map(([id, name]) => ({
      gameId: game.id,
      platformAchievementId: String(id),
      name,
      description: '',
      hidden: false,
      trophyType: 'ACHIEVEMENT' as const,
      points: 0,
    })),
    skipDuplicates: true,
  });
  const totalAchievements = await db.achievement.count({ where: { gameId: game.id } });
  await db.game.update({
    where: { id: game.id },
    data: { totalAchievements, schemaSyncedAt: new Date() },
  });
  await refreshSharedTier(game.id);
  return game;
}

async function fillWowDetail(achievement: { id: string; platformAchievementId: string }) {
  const id = achievement.platformAchievementId;
  const { detail, media } = await fetchWowDetail(id);
  const icon = media.assets?.find((asset) => asset.key === 'icon')?.value ?? null;
  const translations = Object.entries(LOCALES).map(([locale, code]) => ({
    achievementId: achievement.id,
    locale,
    name: detail.name[code] ?? '',
    description: detail.description?.[code] ?? '',
  }));
  await db.$transaction([
    db.achievement.update({
      where: { id: achievement.id },
      data: {
        name: detail.name[BASE_LOCALE],
        description: detail.description?.[BASE_LOCALE] ?? '',
        points: detail.points ?? 0,
        iconUrl: icon,
        iconLockedUrl: icon,
      },
    }),
    db.achievementTranslation.deleteMany({ where: { achievementId: achievement.id } }),
    db.achievementTranslation.createMany({
      data: translations.filter((row) => row.name),
      skipDuplicates: true,
    }),
  ]);
}

let filling: Promise<void> | null = null;

/** Un seul remplissage à la fois ; le balayage horaire reprend ce qui reste. */
export function fillWowCatalog() {
  return (filling ??= (async () => {
    const missing = await db.achievement.findMany({
      where: {
        iconUrl: null,
        game: { platform: 'BLIZZARD', platformGameId: WOW_GAME },
      },
      select: { id: true, platformAchievementId: true },
      take: env().BLIZZARD_DETAILS_PER_RUN,
    });
    await mapLimit(missing, concurrency(), (achievement) =>
      fillWowDetail(achievement).catch((cause) =>
        log.error(`Succès WoW ${achievement.platformAchievementId} :`, cause),
      ),
    );
  })().finally(() => {
    filling = null;
  }));
}

export async function refreshSc2Catalog() {
  const game = await upsertGame({
    platform: 'BLIZZARD',
    platformGameId: SC2_GAME,
    name: SC2_NAME,
    coverUrl: SC2_IMAGE,
    headerUrl: SC2_IMAGE,
  });
  if (!game.schemaSyncedAt || Date.now() - game.schemaSyncedAt.getTime() >= CATALOG_MAX_AGE) {
    const [catalog, english] = await Promise.all([
      fetchSc2Catalog(BASE_LOCALE),
      fetchSc2Catalog('en_GB'),
    ]);
    const kept = new Set(english.filter(isRealSc2Achievement).map((a) => a.id));
    const translated = new Map(catalog.map((a) => [a.id, a]));
    if (!kept.size || [...kept].some((id) => !translated.has(id))) {
      throw new Error('StarCraft II : catalogue de succès incomplet');
    }
    // Retirer seulement les entrées que Blizzard décrit explicitement comme internes.
    // Un identifiant absent d'une réponse partielle ne constitue pas une preuve de retrait.
    const internal = english.filter((a) => !kept.has(a.id)).map((a) => a.id);
    await db.achievement.deleteMany({
      where: { gameId: game.id, platformAchievementId: { in: internal } },
    });
    await saveAchievements(game.id, catalog.filter((a) => kept.has(a.id)).map(mapSc2Achievement));
  }
  return game;
}
