import { Provider } from '#prisma';
import { SEASON_BANNER_REWARD } from '#lib/season';
import { appearanceEligibility, type AppearanceTarget } from './appearance-games';
import { resolveCardBanner } from './card-banner';
import { db } from './db';
import { fetchSteamLook } from './providers/steam';

/** Chaque cible conserve ses réglages ; seules les bannières peuvent porter une récompense. */
export const APPEARANCE_FIELDS = {
  banniere: { game: 'bannerGameId', steam: 'bannerSteam', off: 'bannerOff' },
  fond: { game: 'backgroundGameId', steam: 'backgroundSteam', off: 'backgroundOff' },
} as const;

export const appearanceTarget = (value: unknown): AppearanceTarget =>
  value === 'fond' ? 'fond' : 'banniere';

export type AppearanceMode = 'auto' | 'steam' | 'game' | 'off' | 'reward';

export function appearanceMode(
  profile: Record<'bannerOff' | 'bannerSteam' | 'backgroundOff' | 'backgroundSteam', boolean> &
    Record<'bannerGameId' | 'backgroundGameId', string | null> & { bannerReward: string | null },
  target: AppearanceTarget,
): AppearanceMode {
  const fields = APPEARANCE_FIELDS[target];
  if (target === 'banniere' && profile.bannerReward) return 'reward';
  if (profile[fields.off]) return 'off';
  if (profile[fields.steam]) return 'steam';
  return profile[fields.game] ? 'game' : 'auto';
}

const clearBanner = (target: AppearanceTarget) =>
  target === 'banniere' ? { bannerEditionId: null, bannerReward: null } : {};

/** Un mode Steam garde le jeu en réserve si le fond Steam disparaît. */
export async function setAppearanceMode(userId: string, target: AppearanceTarget, mode: unknown) {
  if (mode !== 'auto' && mode !== 'steam' && mode !== 'off') return false;
  const fields = APPEARANCE_FIELDS[target];
  await db.user.update({
    where: { id: userId },
    data: {
      [fields.off]: mode === 'off',
      [fields.steam]: mode === 'steam',
      ...(mode !== 'steam' && { [fields.game]: null }),
      ...clearBanner(target),
    },
  });
  return true;
}

export async function chooseAppearanceGame(
  userId: string,
  target: AppearanceTarget,
  gameId: string,
) {
  const owned = await db.userGame.findFirst({
    where: { userId, gameId, hidden: false, game: appearanceEligibility(target) },
    select: { gameId: true },
  });
  if (!owned) return false;
  const fields = APPEARANCE_FIELDS[target];
  await db.user.update({
    where: { id: userId },
    data: {
      [fields.off]: false,
      [fields.steam]: false,
      [fields.game]: gameId,
      ...clearBanner(target),
    },
  });
  return true;
}

/** Un gain permanent est équipable, jamais une adresse ou un identifiant libre. */
export async function equipSeasonBanner(userId: string, banner: string) {
  if (
    banner !== SEASON_BANNER_REWARD ||
    !(await db.userBanner.findUnique({
      where: { userId_banner: { userId, banner } },
    }))
  )
    return false;
  await db.user.update({
    where: { id: userId },
    data: {
      bannerReward: banner,
      bannerEditionId: null,
      bannerOff: false,
      bannerSteam: false,
      bannerGameId: null,
    },
  });
  return true;
}

/** Retirer une édition restitue les réglages de bannière conservés en dessous. */
export async function equipEditionBanner(userId: string, editionId: string) {
  if (editionId && !(await resolveCardBanner(userId, editionId))) return false;
  await db.user.update({
    where: { id: userId },
    data: { bannerEditionId: editionId || null, ...(editionId && { bannerReward: null }) },
  });
  return true;
}

export async function equipProfileFrame(userId: string, frame: string) {
  if (frame.startsWith('compte:')) {
    const key = frame.slice('compte:'.length);
    const account = Object.hasOwn(Provider, key)
      ? await db.linkedAccount.findFirst({
          where: { userId, provider: Provider[key as Provider], frameUrl: { not: null } },
          select: { frameUrl: true, frameMotionUrl: true },
        })
      : null;
    if (!account) return false;
    await db.user.update({
      where: { id: userId },
      data: {
        frame: account.frameUrl,
        frameMotionUrl: account.frameMotionUrl,
      },
    });
  } else {
    if (frame && !(await db.userFrame.count({ where: { userId, frame } }))) return false;
    await db.user.update({
      where: { id: userId },
      data: { frame: frame || null, frameMotionUrl: null },
    });
  }
  return true;
}

/** Relit Steam à l'ouverture ; une panne conserve le dernier fond connu. */
export async function refreshSteamBackground(userId: string) {
  const account = await db.linkedAccount.findUnique({
    where: { userId_provider: { userId, provider: 'STEAM' } },
    select: { id: true, providerUserId: true, backgroundUrl: true, backgroundMotionUrl: true },
  });
  if (!account) return null;
  const look = await fetchSteamLook(account.providerUserId);
  const url = look ? (look.backgroundUrl ?? null) : account.backgroundUrl;
  const motion = look ? (look.backgroundMotionUrl ?? null) : account.backgroundMotionUrl;
  if (url !== account.backgroundUrl || motion !== account.backgroundMotionUrl) {
    await db.linkedAccount.update({
      where: { id: account.id },
      data: { backgroundUrl: url, backgroundMotionUrl: motion },
    });
  }
  return { url, motion };
}
