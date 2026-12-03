import { findPsnProfile } from './providers/psn';
import { findRetroProfile } from './providers/retro';

export type BioProvider = 'PSN' | 'RETRO';

export const validBioName = (provider: BioProvider, value: unknown): value is string =>
  typeof value === 'string' &&
  (provider === 'PSN' ? /^[a-zA-Z][a-zA-Z0-9_-]{2,15}$/ : /^[a-zA-Z0-9]{2,20}$/).test(value.trim());

/** Les deux plateformes exposent la même preuve : un identifiant stable et une bio publique. */
export async function bioProfile(provider: BioProvider, key: string, fresh = false) {
  if (provider === 'PSN') {
    const profile = await findPsnProfile(key, fresh);
    return profile
      ? {
          accountId: profile.accountId,
          name: profile.onlineId,
          bio: profile.aboutMe,
          avatarUrl: profile.avatarUrl,
          profileUrl: `https://psnprofiles.com/${encodeURIComponent(profile.onlineId)}`,
        }
      : null;
  }
  const profile = await findRetroProfile(key);
  return profile
    ? {
        accountId: profile.ulid,
        name: profile.username,
        bio: profile.motto,
        avatarUrl: profile.avatarUrl,
        profileUrl: `https://retroachievements.org/user/${encodeURIComponent(profile.username)}`,
      }
    : null;
}
