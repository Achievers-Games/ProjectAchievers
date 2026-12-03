import { applyAccountLook, type AccountLook } from '../accounts';
import { fetchSteamLook } from '../providers/steam';

export type SteamAccount = {
  id: string;
  userId: string;
  providerUserId: string;
  playtimeHidden: boolean;
  syncError: string | null;
  avatarUrl: string | null;
} & AccountLook;

export const accountSelect = {
  id: true,
  userId: true,
  providerUserId: true,
  playtimeHidden: true,
  syncError: true,
  avatarUrl: true,
  avatarMotionUrl: true,
  frameUrl: true,
  frameMotionUrl: true,
  backgroundUrl: true,
  backgroundMotionUrl: true,
} as const;

const sameLook = (account: AccountLook, look: AccountLook) =>
  account.avatarMotionUrl === look.avatarMotionUrl &&
  account.frameUrl === look.frameUrl &&
  account.frameMotionUrl === look.frameMotionUrl &&
  account.backgroundUrl === look.backgroundUrl &&
  account.backgroundMotionUrl === look.backgroundMotionUrl;

/** Le cadre et l'avatar animé, en un appel : rien n'est écrit s'ils n'ont pas changé. */
export async function refreshLook(account: SteamAccount) {
  const look = await fetchSteamLook(account.providerUserId);
  if (look && !sameLook(account, look)) await applyAccountLook(account, look);
}
