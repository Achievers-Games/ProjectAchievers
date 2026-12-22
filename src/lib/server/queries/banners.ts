import type { Platform } from '#prisma';
import { db } from '../db';
import { groupLibrary } from '../library';
import { bestCards, chosenCards } from './library';
import { publicCache } from '../public-cache';
import { MAX_SHOWCASE, publicGames } from './shared';
import { homePodium, type Collector } from './leaderboard';
import { chosenGameSelect, profileArt, toBanner, type GameArt } from '../profile-art';
export { toBanner, type BannerGame, type GameArt } from '../profile-art';

/** Les grandes images de quelques jeux, par adresse : les cartes de vitrine ne les ont pas. */
export async function artBySlug(slugs: string[]) {
  if (!slugs.length) return new Map<string, GameArt>();
  const rows = await db.game.findMany({
    where: { slug: { in: slugs } },
    select: { slug: true, artUrl: true, heroUrl: true },
  });
  return new Map(rows.map(({ slug, ...art }) => [slug, art as GameArt]));
}

/** Un jeu lancé à peine une heure et jamais terminé peut prendre la bannière. */
const BARELY_PLAYED_MINUTES = 60;

/**
 * Ce que le haut de l'accueil dit du joueur, en une seule lecture de sa bibliothèque : ses jeux,
 * ses cartes, son jeu le plus avancé et un jeu à peine lancé, tiré au hasard. Quatre requêtes
 * parcouraient auparavant les mêmes lignes.
 */
export async function playerHead(userId: string, showAdult = false) {
  const [row] = await db.$queryRaw<
    {
      games: number;
      finished: number;
      closest: {
        name: string;
        slug: string;
        headerUrl: string;
        heroUrl: string | null;
        completion: number;
      } | null;
      barelyPlayed: { name: string; slug: string; headerUrl: string; minutes: number } | null;
    }[]
  >`
    WITH library AS MATERIALIZED (
      SELECT g.name, g.slug, g."headerUrl", g."heroUrl", g."totalAchievements", g."adultOnly",
        ug.completion, ug."playtimeMinutes" AS minutes,
        COALESCE(g."familyKey", g.id) AS family, COALESCE(g.console, g.platform::text) AS edition
      FROM "UserGame" ug JOIN "Game" g ON g.id = ug."gameId"
      WHERE ug."userId" = ${userId} AND NOT ug.hidden
    ), versions AS (
      SELECT *, row_number() OVER (PARTITION BY family ORDER BY completion DESC, slug) AS position
      FROM library WHERE NOT "adultOnly"
    ), finished AS (
      SELECT DISTINCT family, edition FROM versions WHERE completion >= 100
    ), next_versions AS (
      SELECT v.family, max(v.completion) AS completion
      FROM versions v LEFT JOIN finished done ON done.family = v.family AND done.edition = v.edition
      WHERE done.family IS NULL AND v.completion > 0 AND v.completion < 100
      GROUP BY v.family
    ), cards AS (
      SELECT best.name, best.slug, best."headerUrl", best."heroUrl", best."totalAchievements",
        best.completion, next_versions.completion AS next
      FROM versions best LEFT JOIN next_versions ON next_versions.family = best.family
      WHERE position = 1
    ), closest AS (
      SELECT name, slug, "headerUrl", "heroUrl", COALESCE(next, completion) AS completion
      FROM cards
      WHERE "headerUrl" IS NOT NULL
        AND (next IS NOT NULL OR (completion < 100 AND "totalAchievements" > 0))
      ORDER BY COALESCE(next, completion) DESC, name, slug LIMIT 1
    ), barely AS (
      -- Un jeu sans succès n'a rien à terminer.
      SELECT name, slug, "headerUrl", minutes FROM library
      WHERE completion < 100 AND minutes > 0 AND minutes < ${BARELY_PLAYED_MINUTES}::int
        AND "headerUrl" IS NOT NULL AND "totalAchievements" > 0
        AND (${showAdult} OR NOT "adultOnly")
      ORDER BY random() LIMIT 1
    )
    SELECT (SELECT count(DISTINCT family)::int FROM library) AS games,
      (SELECT count(DISTINCT family)::int FROM library WHERE completion >= 100) AS finished,
      (SELECT to_jsonb(closest) FROM closest) AS closest,
      (SELECT to_jsonb(barely) FROM barely) AS "barelyPlayed"`;
  return row ?? { games: 0, finished: 0, closest: null, barelyPlayed: null };
}

type Closest = Awaited<ReturnType<typeof playerHead>>['closest'];

/** Le jeu le plus avancé du joueur ; à défaut, ou pour un invité, un jeu au hasard. */
export async function seasonBanner(closest: Closest) {
  if (closest) return toBanner(closest);

  // Un jeu pas encore classé pourrait être un jeu adulte : il ne s'affiche pas à l'accueil.
  const random = await publicCache.read('home:random-banner', async () => {
    const [game] = await db.$queryRaw<
      { name: string; slug: string; headerUrl: string; heroUrl: string | null }[]
    >`
    SELECT name, slug, "headerUrl", "heroUrl"
    FROM "Game"
    WHERE NOT "adultOnly" AND "headerUrl" IS NOT NULL AND "totalAchievements" > 0
      AND (platform <> 'STEAM' OR "contentCheckedAt" IS NOT NULL)
    ORDER BY random()
    LIMIT 1`;
    return game;
  });
  return random ? toBanner(random) : null;
}

/**
 * La carte de vitrine d'un joueur : la première de sa sélection qui a une image d'en-tête.
 * Passer par `userProfile` chargeait toute sa bibliothèque et ses statistiques pour n'en garder
 * qu'une — 150 ms sur le NAS, autant que sa page de profil entière. Seules les familles dont une
 * version est terminée donnent une carte : les autres lignes ne peuvent pas changer le résultat.
 */
export async function showcaseHead(handle: string) {
  const user = await db.user.findUnique({
    where: { handle },
    select: { id: true, showcaseCustom: true },
  });
  if (!user) return null;

  // Les cartes épinglées passent devant, dans l'ordre choisi par le joueur.
  const pins = user.showcaseCustom
    ? await db.pinnedGame.findMany({
        where: { userId: user.id },
        orderBy: { position: 'asc' },
        select: { game: { select: { slug: true } } },
      })
    : [];

  const rows = await db.$queryRaw<
    {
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
    }[]
  >`
    SELECT ug."unlockedCount", ug."completion", ug."platinum", ug."lastUnlockedAt",
           g.id, g.name, g.slug, g.platform, g.console, g."coverUrl", g."headerUrl",
           g."totalAchievements", g."familyKey", g.tier
    FROM "UserGame" ug
    JOIN "Game" g ON g.id = ug."gameId"
    WHERE ug."userId" = ${user.id} AND NOT ug.hidden AND NOT g."adultOnly"
      AND COALESCE(g."familyKey", g.id) IN (
        SELECT COALESCE(done."familyKey", done.id)
        FROM "UserGame" finished
        JOIN "Game" done ON done.id = finished."gameId"
        WHERE finished."userId" = ${user.id} AND NOT finished.hidden
          AND NOT done."adultOnly" AND finished."completion" >= 100
      )`;

  const cards = bestCards(
    groupLibrary(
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
    ),
  );
  const chosen = chosenCards(
    cards,
    pins.map((pin) => pin.game.slug),
  );
  const showcase = (user.showcaseCustom && chosen.length ? chosen : cards).slice(0, MAX_SHOWCASE);
  return showcase.find((card) => card.headerUrl) ?? null;
}

/**
 * Le numéro 1 du classement et le jeu de sa bannière, comme sur son profil. Un fond Steam ou une
 * bannière retirée ne nomment aucun jeu : le premier de sa vitrine prend alors le relais.
 */
async function rankingBanner(leader: Collector | undefined) {
  if (!leader) return { leader: null, game: null };
  const [user, best] = await Promise.all([
    db.user.findUnique({
      where: { handle: leader.handle },
      select: { bannerGame: chosenGameSelect(leader.handle) },
    }),
    showcaseHead(leader.handle),
  ]);
  const art = best ? await artBySlug([best.slug]) : new Map<string, GameArt>();
  const showcase = best?.headerUrl
    ? [{ ...best, ...art.get(best.slug), headerUrl: best.headerUrl }]
    : [];
  // L'accueil est public : un jeu réservé aux adultes n'y passe jamais.
  const chosen = profileArt(
    { off: false, steam: false, game: user?.bannerGame ?? null },
    null,
    showcase,
    false,
    'banner',
  );
  // Seul le jeu de la vitrine apporte un pourcentage : le jeu choisi n'en a pas.
  return { leader, game: chosen?.kind === 'game' ? chosen : null };
}

export async function homeBanners(firstCollector: Collector | undefined, userId?: string) {
  const [season, { leader, game }] = await Promise.all([
    userId ? playerHead(userId).then((head) => seasonBanner(head.closest)) : seasonBanner(null),
    rankingBanner(firstCollector),
  ]);
  return { season, ranking: game, leader };
}

/** La bannière du numéro 1, la même pour tous les visiteurs : gardée avec le podium. */
export const homeRanking = () =>
  publicCache.read('home:ranking', async () => {
    const { leader, game } = await rankingBanner((await homePodium())[0]);
    return { leader, ranking: game };
  });

/** Les jeux qui peuvent habiller l'accueil : les plus joués du site, relus toutes les heures. */
const backdropPool = () =>
  publicCache.read(
    'home:backdrops',
    () =>
      db.game.findMany({
        // Seuls les jeux qui ont une capture plein écran : un bandeau ne remplit pas l'accueil.
        where: { ...publicGames, headerUrl: { not: null }, artUrl: { not: null } },
        orderBy: [{ players: { _count: 'desc' } }, { id: 'asc' }],
        take: 120,
        select: { name: true, slug: true, headerUrl: true, artUrl: true },
      }),
    3_600_000,
  );

/** Un jeu au hasard pour le fond de l'accueil : un autre à chaque visite. */
export async function homeBackdrop(random = Math.random) {
  const pool = await backdropPool();
  const game = pool[Math.floor(random() * pool.length)];
  return game?.headerUrl ? toBanner({ ...game, headerUrl: game.headerUrl }, 'background') : null;
}
