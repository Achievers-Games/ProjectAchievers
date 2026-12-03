import { db } from '../db';
import { issueWebhookSecret } from '../partner-webhooks';
import { issueOAuthClient, rotateOAuthSecret } from '../oauth-provider';

/** Les partenaires de l'API, sans leur secret chiffré. */
export const partnerApps = async () =>
  (
    await db.partnerApp.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        createdAt: true,
        lastUsedAt: true,
        revokedAt: true,
        slug: true,
        webhookUrl: true,
        webhookSecret: true,
        webhookFailures: true,
        webhookLastAttemptAt: true,
        webhookLastError: true,
        oauthClientId: true,
        oauthRedirectUris: true,
      },
    })
  ).map(({ webhookSecret, ...partner }) => ({
    ...partner,
    // Le secret chiffré ne quitte pas le serveur : la page sait seulement s'il existe.
    hasWebhookSecret: webhookSecret !== null,
  }));

/** Un nom de domaine public : ni adresse IP, ni nom interne, que le serveur pourrait joindre chez lui. */
export function isPublicHost(value: string) {
  if (!URL.canParse(value)) return false;
  const host = new URL(value).hostname.toLowerCase();
  if (/^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return false;
  return host.includes('.') && !/(^|\.)(localhost|local|internal|lan|home)$/.test(host);
}

/**
 * Relie le partenaire à ses joueurs (`slug`, comme dans `PartnerLink`) et à son adresse de
 * webhook. Le premier enregistrement d'une adresse crée le secret de signature, rendu une fois.
 * `null` : partenaire introuvable.
 */
export async function savePartnerWebhook(id: string, slug: string, url: string) {
  const app = await db.partnerApp
    .update({
      where: { id },
      data: { slug: slug || null, webhookUrl: url || null, webhookFailures: 0 },
      select: { id: true, name: true, webhookSecret: true },
    })
    .catch(() => null);
  if (!app) return null;
  const webhookSecret = url && !app.webhookSecret ? await issueWebhookSecret(app.id) : undefined;
  return { partnerName: app.name, webhookSecret };
}

/**
 * Les adresses de retour OAuth du partenaire. La première fois, crée aussi son identifiant
 * client et son secret, rendus une seule fois ; ensuite, seules les adresses changent.
 * `null` : partenaire introuvable.
 */
export async function setPartnerOAuth(id: string, uris: string[]) {
  const app = await db.partnerApp.findUnique({
    where: { id },
    select: { id: true, name: true, oauthClientId: true },
  });
  if (!app) return null;
  if (app.oauthClientId) {
    await db.partnerApp.update({ where: { id }, data: { oauthRedirectUris: uris } });
    return { partnerName: app.name, client: undefined };
  }
  return { partnerName: app.name, client: await issueOAuthClient(app.id, uris) };
}

/** Un nouveau secret client, même identifiant : l'ancien cesse de valoir aussitôt. */
export async function rotatePartnerOAuthSecret(id: string) {
  const app = await db.partnerApp.findUnique({
    where: { id },
    select: { id: true, name: true, oauthClientId: true },
  });
  if (!app?.oauthClientId) return null;
  const clientSecret = await rotateOAuthSecret(app.id);
  return { partnerName: app.name, client: { clientId: app.oauthClientId, clientSecret } };
}

/** Un nouveau secret de signature : l'ancien cesse de valoir aussitôt. */
export async function rotatePartnerWebhookSecret(id: string) {
  const app = await db.partnerApp.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!app) return null;
  return { partnerName: app.name, webhookSecret: await issueWebhookSecret(app.id) };
}
