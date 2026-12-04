import { db } from './db';
import { APPEARANCE_FIELDS, appearanceMode, refreshSteamBackground } from './appearance';
import { appearanceGames, type AppearanceTarget } from './appearance-games';
import { profileCardBanner } from './card-banner';
import { isCardsOpen } from './cards-launch';
import { queueAccountEvent } from './partner-webhooks';

export type ProfilePanel = 'avatar' | 'titre' | AppearanceTarget;

export const profilePanel = (value: unknown): ProfilePanel | null =>
  value === 'avatar' || value === 'titre' || value === 'banniere' || value === 'fond'
    ? value
    : null;

/**
 * Ce que le panneau d'un élément du profil propose à son propriétaire : lu à l'ouverture du
 * panneau, pour ne rien coûter aux visites ordinaires du profil.
 */
export async function profileDressing(
  userId: string,
  panel: ProfilePanel,
  { q = '', page = 1 } = {},
) {
  if (panel === 'avatar') {
    const [user, accounts, frames] = await Promise.all([
      db.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          displayName: true,
          avatarUrl: true,
          avatarMotionUrl: true,
          frame: true,
          frameMotionUrl: true,
        },
      }),
      db.linkedAccount.findMany({
        where: { userId },
        orderBy: { provider: 'asc' },
        select: {
          provider: true,
          avatarUrl: true,
          avatarMotionUrl: true,
          frameUrl: true,
          frameMotionUrl: true,
        },
      }),
      db.userFrame.findMany({ where: { userId }, select: { frame: true } }),
    ]);
    // Deux comptes peuvent partager la même image : elle ne se propose qu'une fois.
    const avatars = [
      ...new Map(
        accounts.flatMap((account) =>
          account.avatarUrl
            ? [
                [
                  account.avatarUrl,
                  {
                    url: account.avatarUrl,
                    motion: account.avatarMotionUrl,
                    provider: account.provider,
                  },
                ] as const,
              ]
            : [],
        ),
      ).values(),
    ];
    return {
      panel,
      person: user,
      avatars,
      accountFrames: accounts.flatMap(({ provider, frameUrl, frameMotionUrl }) =>
        frameUrl ? [{ provider, frameUrl, frameMotionUrl }] : [],
      ),
      frames: frames.map((row) => row.frame),
    };
  }
  if (panel === 'titre') {
    const [user, titles] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: userId }, select: { profileTitle: true } }),
      db.userTitle.findMany({ where: { userId }, select: { title: true } }),
    ]);
    return { panel, equipped: user.profileTitle, titles: titles.map((row) => row.title) };
  }

  const fields = APPEARANCE_FIELDS[panel];
  const [profile, steam, banners, cardBanner] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        backgroundOff: true,
        backgroundSteam: true,
        backgroundGameId: true,
        bannerOff: true,
        bannerReward: true,
        bannerSteam: true,
        bannerGameId: true,
      },
    }),
    refreshSteamBackground(userId),
    panel === 'banniere'
      ? db.userBanner.findMany({ where: { userId }, select: { banner: true } })
      : [],
    panel === 'banniere' && isCardsOpen() ? profileCardBanner(userId) : null,
  ]);
  const chosen = profile[fields.game];
  return {
    panel,
    mode: appearanceMode(profile, panel),
    chosen,
    steam,
    q,
    rewards: banners.map((row) => row.banner),
    // Une carte équipée passe devant les réglages ci-dessous, qui restent conservés.
    card: cardBanner ? { name: cardBanner.game.name } : null,
    cards: panel === 'banniere' && isCardsOpen(),
    ...(await appearanceGames(userId, panel, { q, chosen, page })),
  };
}

export type ProfileDressing = Awaited<ReturnType<typeof profileDressing>>;

/** Seule l'image d'un compte lié est acceptée : aucune adresse libre n'atteint les profils. */
export async function equipAvatar(userId: string, url: string) {
  const account = url
    ? await db.linkedAccount.findFirst({
        where: { userId, avatarUrl: url },
        select: { avatarMotionUrl: true },
      })
    : null;
  if (url && !account) return null;
  const before = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { avatarUrl: true },
  });
  await db.user.update({
    where: { id: userId },
    data: { avatarUrl: url || null, avatarMotionUrl: account?.avatarMotionUrl ?? null },
  });
  const changed = before.avatarUrl !== (url || null);
  // Les partenaires ne sont prévenus que d'un vrai changement.
  if (changed) await queueAccountEvent(userId, 'user.updated');
  return { changed };
}
