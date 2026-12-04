import { clanFrameShown, clanFramesFor } from '#lib/frames';
import { appearanceEligibility, appearanceGames, type AppearanceTarget } from './appearance-games';
import { clanImageUrl } from './clan-image';
import { db } from './db';
import { toBanner, type BannerGame } from './profile-art';

/** La bannière et le fond d'un clan, chacun dans sa colonne. */
const CLAN_ART = { banniere: 'bannerGameId', fond: 'backgroundGameId' } as const;

/** Le clan que dirige ce joueur, s'il en est le chef et que l'adresse est bien la sienne. */
async function ownedClan(userId: string, slug?: string) {
  const membership = await db.clanMember.findUnique({
    where: { userId },
    select: { role: true, clan: { select: { id: true, slug: true } } },
  });
  if (membership?.role !== 'OWNER') return null;
  if (slug !== undefined && membership.clan.slug !== slug) return null;
  return membership.clan;
}

export const ownsClan = async (userId: string, slug: string) =>
  Boolean(await ownedClan(userId, slug));

const memberIds = async (clanId: string) =>
  (await db.clanMember.findMany({ where: { clanId }, select: { userId: true } })).map(
    (row) => row.userId,
  );

/** Ce que le panneau d'un élément du clan montre à son chef ; rien pour les autres. */
export async function clanDressing(
  userId: string,
  slug: string,
  panel: 'embleme' | AppearanceTarget,
  { q = '', page = 1 } = {},
) {
  const owned = await ownedClan(userId, slug);
  if (!owned) return null;
  const clan = await db.clan.findUniqueOrThrow({
    where: { id: owned.id },
    select: {
      name: true,
      slug: true,
      imageAt: true,
      imagePending: true,
      frame: true,
      frameChoice: true,
      bannerGameId: true,
      backgroundGameId: true,
      _count: { select: { unlocks: true } },
    },
  });
  if (panel === 'embleme') {
    return {
      panel,
      name: clan.name,
      image: clanImageUrl({ ...clan, imagePending: false }),
      pending: clan.imagePending,
      frame: clan.frame,
      choice: clan.frameChoice,
      earned: clanFramesFor(clan._count.unlocks),
    };
  }
  const chosen = clan[CLAN_ART[panel]];
  return {
    panel,
    chosen,
    q,
    ...(await appearanceGames(await memberIds(owned.id), panel, {
      q,
      chosen,
      page,
      adult: false,
    })),
  };
}

/** « none » retire le cadre, une valeur vide revient au plus beau gagné. */
export async function chooseClanFrame(userId: string, slug: string, frame: string) {
  const owned = await ownedClan(userId, slug);
  if (!owned) return false;
  const unlocks = await db.clanUnlock.count({ where: { clanId: owned.id } });
  const earned: readonly string[] = clanFramesFor(unlocks);
  if (frame && frame !== 'none' && !earned.includes(frame)) return false;
  const choice = frame || null;
  await db.clan.update({
    where: { id: owned.id },
    data: { frameChoice: choice, frame: clanFrameShown(choice, unlocks) },
    select: { id: true },
  });
  return true;
}

/** Un jeu d'un membre, jamais pour adultes ; une valeur vide retire l'image. */
export async function chooseClanArt(
  userId: string,
  slug: string,
  target: AppearanceTarget,
  gameId: string,
) {
  const owned = await ownedClan(userId, slug);
  if (!owned) return false;
  if (gameId) {
    const found = await db.userGame.findFirst({
      where: {
        gameId,
        hidden: false,
        user: { clanMember: { clanId: owned.id } },
        game: { ...appearanceEligibility(target), adultOnly: false },
      },
      select: { gameId: true },
    });
    if (!found) return false;
  }
  await db.clan.update({
    where: { id: owned.id },
    data: { [CLAN_ART[target]]: gameId || null },
    select: { id: true },
  });
  return true;
}

const artSelect = {
  select: { name: true, slug: true, headerUrl: true, artUrl: true, heroUrl: true },
} as const;

/** Les images du clan telles qu'un visiteur les voit. */
export async function clanArt(
  slug: string,
): Promise<{ banner: BannerGame | null; background: BannerGame | null }> {
  const clan = await db.clan.findUnique({
    where: { slug },
    select: { bannerGame: artSelect, backgroundGame: artSelect },
  });
  const art = (
    game: { name: string; slug: string; headerUrl: string | null } | null | undefined,
    use: 'banner' | 'background',
  ) => (game?.headerUrl ? toBanner({ ...game, headerUrl: game.headerUrl }, use) : null);
  return {
    banner: art(clan?.bannerGame, 'banner'),
    background: art(clan?.backgroundGame, 'background'),
  };
}

export type ClanLookInput = Partial<Record<'frame' | 'banner' | 'background', string>>;

/**
 * Enregistre en une fois le cadre, la bannière et le fond que le chef a essayés. Une bannière ou
 * un fond vide retire l'image ; l'emblème, lui, passe par l'analyse d'image à part.
 */
export async function saveClanLook(userId: string, slug: string, input: ClanLookInput) {
  if (input.frame !== undefined && !(await chooseClanFrame(userId, slug, input.frame)))
    return 'frame' as const;
  for (const [field, target] of [
    ['banner', 'banniere'],
    ['background', 'fond'],
  ] as const) {
    const game = input[field];
    if (game !== undefined && !(await chooseClanArt(userId, slug, target, game)))
      return 'art' as const;
  }
  return null;
}
