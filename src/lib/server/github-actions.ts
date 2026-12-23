import { createPublicKey, verify } from 'node:crypto';
import { env } from './env';

const ISSUER = 'https://token.actions.githubusercontent.com';
/** Le numéro du dépôt survit à un changement de nom. */
const REPOSITORY_ID = '1434378106';
const WORKFLOW = '/.github/workflows/deploy.yml@refs/heads/main';
/** Entre deux lectures des clés de GitHub : un faux jeton ne doit pas les redemander en boucle. */
const KEYS_EVERY = 60_000;

type Key = JsonWebKey & { kid?: string };
let keys: Key[] = [];
let readAt = -Infinity;

const decode = (part: string | undefined) =>
  JSON.parse(Buffer.from(part ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;

/**
 * Vrai si GitHub a signé ce jeton pour la mise en ligne de ce dépôt, depuis `main` : aucun secret
 * à garder ni à renouveler. https://docs.github.com/actions/concepts/security/openid-connect
 */
export async function isDeployAction(token: string, now = Date.now()): Promise<boolean> {
  const parts = token.split('.');
  let head: Record<string, unknown>;
  let claims: Record<string, unknown>;
  try {
    head = decode(parts[0]);
    claims = decode(parts[1]);
  } catch {
    return false;
  }
  if (parts.length !== 3 || head?.alg !== 'RS256' || typeof head.kid !== 'string') return false;
  const find = () => keys.find((key) => key.kid === head.kid && key.kty === 'RSA');
  if (!find() && now - readAt > KEYS_EVERY) {
    readAt = now;
    const response = await fetch(`${ISSUER}/.well-known/jwks`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Clés de GitHub : HTTP ${response.status}`);
    keys = ((await response.json()) as { keys: Key[] }).keys;
  }
  const key = find();
  if (
    !key ||
    !verify(
      'RSA-SHA256',
      Buffer.from(`${parts[0]}.${parts[1]}`),
      createPublicKey({ key, format: 'jwk' }),
      Buffer.from(parts[2]!, 'base64url'),
    )
  ) {
    return false;
  }
  return (
    claims.iss === ISSUER &&
    claims.aud === env().ORIGIN &&
    Number(claims.exp) > now / 1000 &&
    claims.repository_id === REPOSITORY_ID &&
    typeof claims.workflow_ref === 'string' &&
    claims.workflow_ref.endsWith(WORKFLOW)
  );
}
