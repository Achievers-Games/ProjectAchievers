import { db } from './db';
import { SEASON_BANNER_REWARD } from '#lib/season';
import {
  APPEARANCE_FIELDS,
  appearanceMode,
  chooseAppearanceGame,
  equipProfileFrame,
  equipSeasonBanner,
  refreshSteamBackground,
  setAppearanceMode,
} from './appearance';
import { equipProfileTitle } from './titles';
import { appearanceGames, type AppearanceTarget } from './appearance-games';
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
  const [profile, steam, banners] = await Promise.all([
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
  ]);
  const chosen = profile[fields.game];
  return {
    panel,
    mode: appearanceMode(profile, panel),
    chosen,
    steam,
    q,
    rewards: banners.map((row) => row.banner),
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

/** Ce que le mode personnalisation envoie à la validation : seuls les éléments changés. */
export type LookInput = Partial<Record<'avatar' | 'frame' | 'title' | ProfileArt, string>>;
type ProfileArt = 'banner' | 'background';
export type LookFailure = 'avatar' | 'frame' | 'title' | 'reward' | 'game' | 'mode';

/** « reward », « game:<id> », ou un mode (auto, steam, off). */
async function applyArt(userId: string, target: AppearanceTarget, value: string) {
  if (value === 'reward')
    return target === 'banniere' && (await equipSeasonBanner(userId, SEASON_BANNER_REWARD))
      ? null
      : ('reward' as const);
  if (value.startsWith('game:'))
    return (await chooseAppearanceGame(userId, target, value.slice('game:'.length)))
      ? null
      : ('game' as const);
  return (await setAppearanceMode(userId, target, value)) ? null : ('mode' as const);
}

/**
 * Enregistre en une fois tout ce que le joueur a essayé en mode personnalisation. Chaque choix
 * passe par la même vérification qu'avant : rien d'inconnu ni de non débloqué n'est équipé.
 */
export async function saveProfileLook(
  userId: string,
  input: LookInput,
): Promise<{ failure: LookFailure } | { avatarChanged: boolean }> {
  let avatarChanged = false;
  if (input.avatar !== undefined) {
    const result = await equipAvatar(userId, input.avatar);
    if (!result) return { failure: 'avatar' };
    avatarChanged = result.changed;
  }
  if (input.frame !== undefined && !(await equipProfileFrame(userId, input.frame)))
    return { failure: 'frame' };
  if (input.title !== undefined && !(await equipProfileTitle(userId, input.title)))
    return { failure: 'title' };
  for (const [field, target] of [
    ['banner', 'banniere'],
    ['background', 'fond'],
  ] as const) {
    const value = input[field];
    const failure = value === undefined ? null : await applyArt(userId, target, value);
    if (failure) return { failure };
  }
  return { avatarChanged };
}
