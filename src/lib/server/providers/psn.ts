import {
  exchangeAccessCodeForAuthTokens,
  exchangeNpssoForAccessCode,
  exchangeRefreshTokenForAuthTokens,
  getProfileFromUserName,
  makeUniversalSearch,
  type AuthorizationPayload,
} from 'psn-api';
import { psnNpsso } from '../psn-npsso';
import { notePsnToken } from '../service-token';

interface ServiceTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

let tokens: ServiceTokens | undefined;

/** Un nouveau NPSSO vient d'être saisi : les jetons tirés de l'ancien ne servent plus. */
export function forgetPsnTokens() {
  tokens = undefined;
}

/** Vérifie un NPSSO auprès de Sony, sans rien enregistrer. Lève une erreur s'il est refusé. */
export async function checkNpsso(npsso: string) {
  await exchangeNpssoForAccessCode(npsso);
}

/** Seul le refus du NPSSO compte comme un jeton mort : une panne réseau ne dit rien de lui. */
async function fromNpsso() {
  const npsso = psnNpsso();
  let code: string;
  try {
    code = await exchangeNpssoForAccessCode(npsso);
  } catch (error) {
    if (npsso && error instanceof Error && /npsso/i.test(error.message)) {
      await notePsnToken(npsso, error.message).catch(() => {});
    }
    throw error;
  }
  const response = await exchangeAccessCodeForAuthTokens(code);
  await notePsnToken(npsso).catch(() => {});
  return response;
}

/**
 * Autorisation du compte de service PSN.
 *
 * Le site n'utilise jamais le NPSSO d'un joueur : ce jeton vaut un mot de passe.
 * Le compte de service lit seulement les trophées que les joueurs laissent publics.
 */
export async function psnAuthorization(): Promise<AuthorizationPayload> {
  if (tokens && tokens.expiresAt > Date.now() + 60_000) return { accessToken: tokens.accessToken };
  // Deux jeux lus de front demandaient chacun un nouveau jeton avec le même rafraîchissement,
  // que Sony n'accepte qu'une fois : tous attendent désormais le même échange.
  refreshing ??= renewTokens().finally(() => {
    refreshing = undefined;
  });
  return { accessToken: (await refreshing).accessToken };
}

let refreshing: Promise<ServiceTokens> | undefined;

async function renewTokens() {
  const response = await (tokens
    ? exchangeRefreshTokenForAuthTokens(tokens.refreshToken).catch(fromNpsso)
    : fromNpsso());

  tokens = {
    accessToken: response.accessToken,
    refreshToken: response.refreshToken,
    expiresAt: Date.now() + response.expiresIn * 1000,
  };
  return tokens;
}

interface PsnProfile {
  accountId: string;
  onlineId: string;
  aboutMe: string;
  avatarUrl: string | null;
}

/** La recherche du compte retourne souvent sur le même pseudo ; la preuve de bio, jamais en cache. */
const PROFILE_TTL = 10 * 60_000;
const MAX_PROFILES = 500;
const profiles = new Map<string, { profile: PsnProfile; at: number }>();

export async function findPsnProfile(onlineId: string, fresh = false): Promise<PsnProfile | null> {
  if (!fresh) {
    const cached = profiles.get(onlineId);
    if (cached && Date.now() - cached.at < PROFILE_TTL) return cached.profile;
  }
  try {
    const { profile } = await getProfileFromUserName(await psnAuthorization(), onlineId);
    const found: PsnProfile = {
      accountId: profile.accountId,
      onlineId: profile.onlineId,
      aboutMe: profile.aboutMe ?? '',
      avatarUrl: profile.avatarUrls?.at(-1)?.avatarUrl ?? null,
    };
    profiles.set(onlineId, { profile: found, at: Date.now() });
    // Les pseudos viennent des visiteurs : sans plafond, le cache grossirait sans fin.
    if (profiles.size > MAX_PROFILES) profiles.delete(profiles.keys().next().value as string);
    return found;
  } catch (error) {
    if (error instanceof Error && /not found|2105356/i.test(error.message)) return null;
    throw error;
  }
}

export interface PsnSuggestion {
  onlineId: string;
  avatarUrl: string | null;
}

const searches = new Map<string, { found: PsnSuggestion[]; at: number }>();

/** Le pseudo exact, puis ceux qui commencent par la saisie, puis ceux qui la contiennent. */
function rank(onlineId: string, term: string) {
  const name = onlineId.toLowerCase();
  if (name === term) return 0;
  if (name.startsWith(term)) return 1;
  return name.includes(term) ? 2 : 3;
}

/**
 * Les comptes proposés pendant la saisie, reclassés : l'ordre de Sony est approximatif, et un
 * pseudo qui commence par la saisie peut y sortir dixième.
 */
export async function searchPsnProfiles(term: string): Promise<PsnSuggestion[]> {
  const key = term.toLowerCase();
  const cached = searches.get(key);
  if (cached && Date.now() - cached.at < PROFILE_TTL) return cached.found;
  const { domainResponses } = await makeUniversalSearch(
    await psnAuthorization(),
    term,
    'SocialAllAccounts',
  );
  const found = (domainResponses?.[0]?.results ?? [])
    .map(({ socialMetadata: { onlineId, avatarUrl } }) => ({
      onlineId,
      // Sony sert encore certains avatars en http, que le navigateur bloquerait.
      avatarUrl: avatarUrl?.replace(/^http:/, 'https:') || null,
    }))
    .sort((a, b) => rank(a.onlineId, key) - rank(b.onlineId, key));
  searches.set(key, { found, at: Date.now() });
  if (searches.size > MAX_PROFILES) searches.delete(searches.keys().next().value as string);
  return found;
}

export { newBioCode as newPsnCode, bioContainsCode } from '../bio-proof';
