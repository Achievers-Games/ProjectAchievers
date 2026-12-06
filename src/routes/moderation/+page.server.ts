import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';
import { signupStats } from '#lib/server/auth-events';
import { issuePartnerKey, revokePartnerKey } from '#lib/server/partner-api';
import { isRedirectUri } from '#lib/server/oauth-provider';
import { psnTokenState, savePsnNpsso } from '#lib/server/service-token';
import { requireModerator } from '#lib/server/moderator';
import { resolveSteamReview } from '#lib/server/sync/store';
import { openReports, resolveReport } from '#lib/server/moderation/reports';
import {
  crossProgressGames,
  importSuggestions,
  setCrossProgress,
  steamQueue,
} from '#lib/server/moderation/steam-queue';
import {
  isPublicHost,
  partnerApps,
  rotatePartnerOAuthSecret,
  rotatePartnerWebhookSecret,
  savePartnerWebhook,
  setPartnerOAuth,
} from '#lib/server/moderation/partners';
import { pendingEmblems, reviewEmblem } from '#lib/server/moderation/emblems';
import { recentFeedback, setFeedbackStatus } from '#lib/server/feedback';
import { m } from '#lib/paraglide/messages';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, depends, url }) => {
  const moderator = requireModerator(locals);
  depends('app:steam-review');
  const admin = moderator.role === 'ADMIN';

  // Rien ici ne dépend du reste : lues l'une après l'autre, ces rubriques faisaient attendre le
  // modérateur à chaque décision.
  const [
    steam,
    suggestions,
    crossProgress,
    emblems,
    feedback,
    reports,
    signups,
    psnToken,
    partners,
  ] = await Promise.all([
    steamQueue(url.searchParams),
    importSuggestions(),
    crossProgressGames(),
    pendingEmblems(),
    recentFeedback(),
    openReports(),
    // Le suivi des inscriptions : des chiffres sur tout le site, réservés aux administrateurs.
    admin ? signupStats() : undefined,
    // Le jeton du site ne regarde que les administrateurs, qui le renouvellent.
    admin ? psnTokenState() : undefined,
    // Les clés de l'API partenaire aussi : elles ouvrent les données du site à un autre.
    admin ? partnerApps() : undefined,
  ]);

  return {
    ...steam,
    importSuggestions: suggestions,
    crossProgressGames: crossProgress,
    emblems,
    signups,
    psnToken,
    partners,
    feedback,
    reports,
  };
};

const feedbackStatus = z.enum(['NEW', 'PLANNED', 'DONE', 'DECLINED']);

function requireAdmin(locals: App.Locals) {
  const user = requireModerator(locals);
  if (user.role !== 'ADMIN') error(404, m.not_found());
  return user;
}

const partnerName = z.string().trim().min(2).max(40);

/** Seule une adresse HTTPS reçoit les succès : ils ne doivent pas circuler en clair. */
const partnerWebhook = z.object({
  id: z.string().min(1),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^([a-z0-9-]{2,30})?$/),
  url: z
    .string()
    .trim()
    .max(500)
    .refine((value) => value === '' || (/^https:\/\/[^\s]+$/.test(value) && isPublicHost(value))),
});

/** Un NPSSO fait 64 caractères ; la marge couvre un changement de format chez Sony. */
const npsso = z
  .string()
  .trim()
  .min(32)
  .max(256)
  .regex(/^[A-Za-z0-9_-]+$/);

export const actions: Actions = {
  steamReview: async ({ request, locals }) => {
    const moderator = requireModerator(locals);
    const form = await request.formData();
    const id = z.string().min(1).max(100).safeParse(form.get('id'));
    const version = Number(form.get('version'));
    const action = z.enum(['approve', 'selected', 'suspend']).safeParse(form.get('decision'));
    if (!id.success || !Number.isFinite(version) || !action.success) {
      return fail(400, { error: m.action_failed() });
    }
    const accepted = form.getAll('accepted').filter((value) => typeof value === 'string');
    const updated = await resolveSteamReview(
      id.data,
      new Date(version),
      moderator.id,
      accepted,
      action.data,
      form.get('allowBatches') === '1',
    );
    if (!updated) return fail(409, { error: m.steam_review_changed() });
  },
  /** Marque un jeu comme reprenant une progression d'une autre plateforme, ou l'en retire. */
  crossProgress: async ({ request, locals }) => {
    requireModerator(locals);
    const form = await request.formData();
    const id = z.string().min(1).max(100).safeParse(form.get('id'));
    if (!id.success) return fail(400, { error: m.action_failed() });
    await setCrossProgress(id.data, form.get('value') === '1');
  },
  /** Remplace le jeton du compte de service PSN, vérifié par Sony avant d'être enregistré. */
  psnToken: async ({ request, locals }) => {
    requireAdmin(locals);
    const parsed = npsso.safeParse((await request.formData()).get('npsso'));
    const rejected = { psn: true, error: m.mod_psn_token_rejected() };
    if (!parsed.success) return fail(400, rejected);
    if (!(await savePsnNpsso(parsed.data))) return fail(400, rejected);
    return { psn: true, success: m.mod_psn_token_saved() };
  },

  /** Crée la clé d'un partenaire, ou la remplace : elle ne s'affiche qu'une fois. */
  partnerKey: async ({ request, locals }) => {
    requireAdmin(locals);
    const name = partnerName.safeParse((await request.formData()).get('name'));
    if (!name.success) return fail(400, { error: m.action_failed() });
    const { key } = await issuePartnerKey(name.data);
    return { partnerKey: key, partnerName: name.data };
  },

  partnerRevoke: async ({ request, locals }) => {
    requireAdmin(locals);
    const id = String((await request.formData()).get('id'));
    await revokePartnerKey(id).catch(() => null);
  },

  /**
   * Relie le partenaire à ses joueurs (`slug`, comme dans `PartnerLink`) et à son adresse de
   * webhook. Le premier enregistrement d'une adresse crée le secret de signature, montré une fois.
   */
  partnerWebhook: async ({ request, locals }) => {
    requireAdmin(locals);
    const form = await request.formData();
    const parsed = partnerWebhook.safeParse({
      id: form.get('id'),
      slug: form.get('slug'),
      url: form.get('url'),
    });
    if (!parsed.success) return fail(400, { error: m.mod_partner_webhook_invalid() });
    const { id, slug, url } = parsed.data;
    const saved = await savePartnerWebhook(id, slug, url);
    if (!saved) return fail(400, { error: m.mod_partner_webhook_invalid() });
    if (saved.webhookSecret) return saved;
  },

  /**
   * Les adresses de retour OAuth du partenaire. La première fois, crée aussi son identifiant
   * client et son secret, montrés une seule fois ; ensuite, seules les adresses changent.
   */
  partnerOAuth: async ({ request, locals }) => {
    requireAdmin(locals);
    const form = await request.formData();
    const id = String(form.get('id') ?? '');
    const uris = String(form.get('uris') ?? '')
      .split(/\s+/)
      .filter(Boolean);
    if (uris.length === 0 || uris.length > 10 || !uris.every(isRedirectUri)) {
      return fail(400, { error: m.mod_partner_oauth_invalid() });
    }
    const saved = await setPartnerOAuth(id, uris);
    if (!saved) return fail(400, { error: m.action_failed() });
    if (saved.client) return { oauthClient: saved.client, partnerName: saved.partnerName };
  },

  /** Un nouveau secret client, même identifiant : l'ancien cesse de valoir aussitôt. */
  partnerOAuthSecret: async ({ request, locals }) => {
    requireAdmin(locals);
    const id = String((await request.formData()).get('id') ?? '');
    const rotated = await rotatePartnerOAuthSecret(id);
    if (!rotated) return fail(400, { error: m.action_failed() });
    return { oauthClient: rotated.client, partnerName: rotated.partnerName };
  },

  /** Un nouveau secret de signature : l'ancien cesse de valoir aussitôt. */
  partnerWebhookSecret: async ({ request, locals }) => {
    requireAdmin(locals);
    const id = String((await request.formData()).get('id'));
    const rotated = await rotatePartnerWebhookSecret(id);
    if (!rotated) return fail(400, { error: m.action_failed() });
    return rotated;
  },

  feedback: async ({ request, locals }) => {
    requireModerator(locals);
    const form = await request.formData();
    const status = feedbackStatus.safeParse(form.get('status'));
    if (!status.success) return fail(400, { error: m.action_failed() });
    const reply = form.get('reply');
    await setFeedbackStatus(
      String(form.get('id')),
      status.data,
      typeof reply === 'string' ? reply : undefined,
    );
  },

  emblem: async ({ request, locals }) => {
    requireModerator(locals);
    const form = await request.formData();
    await reviewEmblem(String(form.get('id')), form.get('keep') === '1');
  },

  resolve: async ({ request, locals }) => {
    requireModerator(locals);
    const form = await request.formData();
    const resolved = await resolveReport(String(form.get('id')), form.get('hide') === '1');
    if (!resolved) return fail(404, { error: m.mod_report_missing() });
  },
};
