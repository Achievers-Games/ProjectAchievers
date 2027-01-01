import { canSeeCards } from './cards-launch';
import { frameThemes } from './frame-themes';
import { familyCovers } from './game-covers';
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { Platform } from '#prisma';
import { m } from '#lib/paraglide/messages';
import { db } from './db';
import { reviewsOfGames } from './reviews';
import { floorOf } from '#lib/shelf-floors';
import { drawGame, listGames, PAGE_SIZE, type GameStatus } from './queries';

/** Les consoles se filtrent à part : chacune donne son propre exemplaire. */
const CONSOLES: Record<string, { platform: Platform; consoles: string[] }> = {
  PS3: { platform: 'PSN', consoles: ['PS3'] },
  PS4: { platform: 'PSN', consoles: ['PS4'] },
  PS5: { platform: 'PSN', consoles: ['PS5'] },
  VITA: { platform: 'PSN', consoles: ['Vita'] },
  X360: { platform: 'XBOX', consoles: ['360'] },
  XONE: { platform: 'XBOX', consoles: ['One', 'Series'] },
};

const TIER_FILTERS = ['bronze', 'argent', 'or', 'diamant', 'prismatique', 'legendaire'];

const query = z.object({
  q: z.string().trim().max(80).optional().catch(undefined),
  joueur: z.string().trim().max(24).optional().catch(undefined),
  plateforme: z
    .enum([
      'STEAM',
      'PSN',
      'PS3',
      'PS4',
      'PS5',
      'VITA',
      'XBOX',
      'X360',
      'XONE',
      'RETRO',
      'BLIZZARD',
    ])
    .optional()
    .catch(undefined),
  // Sans tri choisi, les jeux à finir se rangent par avancée, les autres par nom.
  tri: z
    .enum(['nom', 'recent', 'progression', 'succes', 'rarete', 'note', 'difficulte'])
    .optional()
    .catch(undefined),
  difficulte: z.enum(['facile', 'moyen', 'difficile']).optional().catch(undefined),
  ordre: z.enum(['asc', 'desc']).optional().catch(undefined),
  // Le jeu qui vient de sortir du tirage au sort.
  sauf: z.string().max(40).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  vue: z
    .preprocess(
      // Les anciens liens vers la grille et la liste mènent aux cartes.
      (value) => (value === 'grille' || value === 'liste' ? 'cartes' : value),
      z.enum(['boites', 'cartes']),
    )
    .catch('boites'),
  // « platine » était l'ancien nom du niveau : les liens déjà partagés restent valables.
  filtre: z
    .preprocess(
      (value) => (value === 'platine' ? 'diamant' : value),
      z.enum([
        'termines',
        'restants',
        'saison',
        'caches',
        'non-possedes',
        'bronze',
        'argent',
        'or',
        'diamant',
        'prismatique',
        'legendaire',
      ]),
    )
    .optional()
    .catch(undefined),
  // La rareté du jeu se combine avec tout le reste : « Non 100 % » et « Légendaire ».
  niveau: z
    .preprocess(
      (value) => (value === 'platine' ? 'diamant' : value),
      z.enum(['bronze', 'argent', 'or', 'diamant', 'prismatique', 'legendaire']),
    )
    .optional()
    .catch(undefined),
});

/** Lecture commune à la page Jeux, au chargement au défilement et au tirage d'un jeu à finir. */
export async function gamesFromUrl(
  url: URL,
  user: App.Locals['user'],
  recordTiming?: (metric: string, duration: number) => void,
  draw = false,
) {
  const parsed = query.parse(Object.fromEntries(url.searchParams));
  // Les anciens liens passaient le niveau dans « filtre ».
  const legacy = TIER_FILTERS.includes(parsed.filtre ?? '') ? parsed.filtre : undefined;
  const params = {
    ...parsed,
    filtre: legacy ? undefined : parsed.filtre,
    niveau: parsed.niveau ?? (legacy as typeof parsed.niveau),
  };
  // Un membre voit ses jeux ; le catalogue complet reste pour les visiteurs.
  const player = params.joueur
    ? await db.user.findFirst({
        where: { handle: params.joueur, OR: [{ isPublic: true }, { id: user?.id ?? '' }] },
        select: { id: true, handle: true, displayName: true },
      })
    : null;
  if (params.joueur && !player) error(404, m.profile_not_found());

  const ownerId = player?.id ?? user?.id;
  const own = ownerId === user?.id;
  const mine = Boolean(ownerId);
  // La saison, les jeux cachés et les jeux à acheter ne regardent que leur propriétaire.
  const private_ = ['saison', 'caches', 'non-possedes'].includes(params.filtre ?? '');
  const status: GameStatus | undefined =
    !mine || (private_ && !own) ? undefined : (params.filtre as GameStatus | undefined);
  const ongoing = status === 'restants' || status === 'saison';
  // La progression n'existe que pour les jeux du joueur.
  // Un jeu à acheter n'a pas de progression : il se range d'abord par la carte qu'il donne.
  const shopping = status === 'non-possedes';
  const tri =
    params.tri === 'progression' && (!mine || shopping)
      ? shopping
        ? 'rarete'
        : 'nom'
      : (params.tri ?? (ongoing ? 'progression' : shopping ? 'rarete' : 'nom'));
  const chosen = params.plateforme ? CONSOLES[params.plateforme] : undefined;
  const platform = chosen?.platform ?? (params.plateforme as Platform | undefined);
  const ordre = params.ordre ?? (tri === 'nom' ? 'asc' : 'desc');

  const filters = {
    q: params.q || undefined,
    platform,
    consoles: chosen?.consoles,
    ownerId,
    status,
    tier: TIER_FILTERS.indexOf(params.niveau ?? '') + 1 || undefined,
    difficulty: params.difficulte,
    showAdult: user?.showAdult,
  };
  const drawn =
    draw && ownerId && own ? await drawGame({ ...filters, ownerId }, params.sauf) : null;
  const { games, total } = draw
    ? { games: drawn ? [drawn] : [], total: 0 }
    : await listGames(
        { ...filters, sort: tri, direction: ordre, page: params.page },
        user?.id ?? null,
        recordTiming,
      );

  // Une image ne se montre aux autres que sur un jeu fini, comme les bannières des profils.
  const shownCovers =
    ownerId && canSeeCards(user)
      ? games.filter((game) => own || (game.progress?.completion ?? 0) >= 100)
      : [];
  const [reviews, themes, covers] = await Promise.all([
    reviewsOfGames(games.map((game) => game.id)),
    frameThemes(games.map((game) => game.id)),
    familyCovers(
      ownerId ?? '',
      shownCovers.flatMap((game) => game.family ?? []),
    ),
  ]);

  const now = Date.now();
  return {
    games: games.map(({ family, updatedAt, ...game }) => {
      const review = reviews.get(game.id) ?? null;
      const images = family ? covers.get(family) : undefined;
      return {
        ...game,
        review,
        floor: floorOf({ ...game, review, updatedAt }, { sort: tri, ongoing, now }),
        theme: themes.get(game.id) ?? 'classic',
        cover: images?.cover ?? null,
        covers: own ? (images?.choices ?? []) : [],
      };
    }),
    total,
    params: {
      ...params,
      tri,
      ordre,
      mine,
      filtre: status,
    },
    player: own ? null : player,
    pages: Math.ceil(total / PAGE_SIZE),
  };
}
