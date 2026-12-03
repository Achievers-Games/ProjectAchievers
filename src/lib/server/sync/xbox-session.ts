import { db } from '../db';
import { decrypt, encrypt } from '../crypto';
import {
  openXboxSession,
  refreshMicrosoftTokens,
  XboxAuthError,
  type XboxSession,
} from '../providers/xbox';
import { SyncError } from './errors';
import type { ProviderSync } from './types';

export async function connect(
  account: Parameters<ProviderSync>[0]['account'],
): Promise<XboxSession> {
  if (!account.refreshTokenEnc) {
    throw new SyncError('sync_xbox_relink', true);
  }
  try {
    const tokens = await refreshMicrosoftTokens(decrypt(account.refreshTokenEnc));
    await db.linkedAccount.update({
      where: { id: account.id },
      data: {
        accessTokenEnc: encrypt(tokens.accessToken),
        refreshTokenEnc: encrypt(tokens.refreshToken),
        tokenExpiresAt: tokens.expiresAt,
      },
    });
    return await openXboxSession(tokens.accessToken);
  } catch (cause) {
    // Une panne passagère ne doit pas obliger le joueur à relier son compte.
    if (cause instanceof XboxAuthError) throw new SyncError('sync_xbox_expired', true);
    throw cause;
  }
}
