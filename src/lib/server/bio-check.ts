import { Prisma } from '#prisma';
import { logger } from '#lib/logger';
import { resolveIdentityInTransaction } from './accounts';
import { db } from './db';
import { bioProfile, validBioName, type BioProvider } from './bio-profiles';
import { bioContainsCode, newBioCode } from './bio-proof';
import { rateLimit } from './rate-limit';
import { enqueueSync } from './sync/scheduling';

const CODE_LIFETIME = 30 * 60 * 1000;
const log = logger('Vérification de profil');

/**
 * PSN et RetroAchievements n'ont pas de connexion OAuth : le joueur prouve qu'il possède le
 * profil en y posant un code. Les trois étapes sont les mêmes pour les deux plateformes.
 */
export type { BioProvider } from './bio-profiles';

type BioFailure =
  | {
      ok: false;
      reason:
        | 'invalid'
        | 'too_fast'
        | 'unavailable'
        | 'not_found'
        | 'expired'
        | 'changed'
        | 'provider_taken';
    }
  | { ok: false; reason: 'missing_code'; code: string };
type BioConfirmation =
  | BioFailure
  | { ok: true; kind: 'linked' }
  | { ok: true; kind: 'merge'; sourceId: string; providerUserId: string };

const failed = (reason: Exclude<BioFailure['reason'], 'missing_code'>): BioFailure => ({
  ok: false,
  reason,
});
const lockCheck = (tx: Prisma.TransactionClient, userId: string) =>
  tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bio-check:${userId}`}, 0))::text`;

async function lookup(provider: BioProvider, key: string, fresh = false) {
  try {
    return await bioProfile(provider, key, fresh);
  } catch (cause) {
    log.error(`Recherche ${provider} :`, cause);
    return undefined;
  }
}

/** Chaque recherche sollicite le compte de service du site : dix essais par quart d'heure suffisent. */
export const bioSearchTooFast = (userId: string) =>
  !rateLimit(`recherche-profil:${userId}`, 10, 15 * 60_000);

/** Un nouveau code remplace le précédent : une seule vérification en cours par joueur. */
export async function startBioCheck(
  userId: string,
  provider: BioProvider,
  name: unknown,
): Promise<BioFailure | { ok: true; kind: 'started' }> {
  if (!validBioName(provider, name)) return failed('invalid');
  if (bioSearchTooFast(userId)) return failed('too_fast');
  const profile = await lookup(provider, name.trim());
  if (profile === undefined) return failed('unavailable');
  if (!profile) return failed('not_found');
  const data = {
    provider,
    onlineId: profile.name,
    accountId: profile.accountId,
    code: newBioCode(),
    expiresAt: new Date(Date.now() + CODE_LIFETIME),
  };
  await db.$transaction(async (tx) => {
    await lockCheck(tx, userId);
    await tx.psnVerification.upsert({
      where: { userId },
      update: data,
      create: { ...data, userId },
    });
  });
  return { ok: true, kind: 'started' };
}

/** La vérification en cours pour cette plateforme, si elle n'a pas expiré. */
export async function pendingBioCheck(userId: string, provider: BioProvider) {
  const pending = await db.psnVerification.findUnique({ where: { userId } });
  return pending?.provider === provider && pending.expiresAt > new Date() ? pending : null;
}

export async function cancelBioCheck(userId: string) {
  await db.$transaction(async (tx) => {
    await lockCheck(tx, userId);
    await tx.psnVerification.deleteMany({ where: { userId } });
  });
}

/** Aucun appel réseau dans la transaction ; la preuve est revérifiée juste avant son utilisation. */
export async function confirmBioCheck(
  userId: string,
  provider: BioProvider,
): Promise<BioConfirmation> {
  const pending = await pendingBioCheck(userId, provider);
  if (!pending) return failed('expired');
  const profile = await lookup(
    provider,
    provider === 'PSN' ? pending.onlineId : pending.accountId,
    true,
  );
  if (profile === undefined) return failed('unavailable');
  if (!profile || profile.accountId !== pending.accountId) return failed('changed');
  if (!bioContainsCode(profile.bio, pending.code))
    return { ok: false, reason: 'missing_code', code: pending.code };

  let result: BioConfirmation;
  for (let attempt = 0; ; attempt++) {
    try {
      result = await db.$transaction(async (tx): Promise<BioConfirmation> => {
        await lockCheck(tx, userId);
        const current = await tx.psnVerification.findUnique({ where: { userId } });
        if (
          !current ||
          current.provider !== provider ||
          current.code !== pending.code ||
          current.accountId !== pending.accountId ||
          current.expiresAt.getTime() !== pending.expiresAt.getTime() ||
          current.expiresAt <= new Date()
        )
          return failed('expired');
        const linked = await resolveIdentityInTransaction(
          tx,
          {
            provider,
            providerUserId: profile.accountId,
            displayName: profile.name,
            avatarUrl: profile.avatarUrl,
            profileUrl: profile.profileUrl,
          },
          userId,
        );
        if (!linked.ok && linked.reason === 'provider_taken') return failed('provider_taken');
        await tx.psnVerification.delete({ where: { userId } });
        return linked.ok
          ? { ok: true, kind: 'linked' }
          : {
              ok: true,
              kind: 'merge',
              sourceId: linked.ownerId,
              providerUserId: profile.accountId,
            };
      });
      break;
    } catch (cause) {
      // Une autre connexion a pu créer le compte ; une nouvelle transaction retrouve son propriétaire.
      if (
        attempt === 0 &&
        cause instanceof Prisma.PrismaClientKnownRequestError &&
        cause.code === 'P2002'
      )
        continue;
      throw cause;
    }
  }
  if (result.ok && result.kind === 'linked') await enqueueSync(userId, provider);
  return result;
}
