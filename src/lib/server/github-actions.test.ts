import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDeployAction } from './github-actions';
import { env } from './env';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const now = Date.now();
const claims = () => ({
  iss: 'https://token.actions.githubusercontent.com',
  aud: env().ORIGIN,
  exp: now / 1000 + 300,
  repository_id: '1434378106',
  workflow_ref: 'Achievers-Games/ProjectAchievers/.github/workflows/deploy.yml@refs/heads/main',
});
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
function token(change: object = {}, head: object = {}) {
  const body = `${encode({ alg: 'RS256', kid: 'cle', ...head })}.${encode({ ...claims(), ...change })}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`;
}

afterEach(() => vi.unstubAllGlobals());

describe('jeton de la mise en ligne', () => {
  it('n’accepte que la mise en ligne de ce dépôt depuis main', async () => {
    const fetched = vi.fn(async () =>
      Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'cle' }] }),
    );
    vi.stubGlobal('fetch', fetched);
    expect(await isDeployAction(token(), now)).toBe(true);
    for (const change of [
      { aud: 'https://ailleurs.test' },
      { iss: 'https://ailleurs.test' },
      { exp: now / 1000 - 1 },
      { repository_id: '1' },
      { workflow_ref: 'a/b/.github/workflows/deploy.yml@refs/heads/autre' },
      { workflow_ref: 'a/b/.github/workflows/ci.yml@refs/heads/main' },
    ]) {
      expect(await isDeployAction(token(change), now), JSON.stringify(change)).toBe(false);
    }
    const [head, , signature] = token().split('.');
    expect(await isDeployAction(`${head}.${encode({ ...claims(), x: 1 })}.${signature}`, now)).toBe(
      false,
    );
    expect(await isDeployAction(token({}, { alg: 'none' }), now)).toBe(false);
    expect(await isDeployAction('pas.un.jeton', now)).toBe(false);
    expect(await isDeployAction('', now)).toBe(false);
    // Une clé inconnue ne fait pas relire celles de GitHub à chaque essai.
    expect(await isDeployAction(token({}, { kid: 'autre' }), now)).toBe(false);
    expect(fetched).toHaveBeenCalledTimes(1);
  });
});
