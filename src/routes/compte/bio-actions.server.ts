import { fail, type Action } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages';
import { requireLogin } from '#lib/server/auth';
import {
  cancelBioCheck,
  confirmBioCheck,
  startBioCheck,
  type BioProvider,
} from '#lib/server/bio-check';
import { saveMerge } from '#lib/server/merge';
import type { Actions } from './$types';

const requireUser = (locals: App.Locals) => requireLogin(locals, '/compte');
type BioFailure = Extract<Awaited<ReturnType<typeof confirmBioCheck>>, { ok: false }>;

/** Les services renvoient des raisons ; seule la frontière HTTP choisit statut et traduction. */
function failure(provider: BioProvider, result: BioFailure) {
  const psn = provider === 'PSN';
  switch (result.reason) {
    case 'invalid':
      return fail(400, { error: psn ? m.psn_id_invalid() : m.retro_id_invalid() });
    case 'too_fast':
      return fail(429, { error: m.too_fast() });
    case 'unavailable':
      return fail(502, { error: psn ? m.psn_down() : m.retro_down() });
    case 'not_found':
      return fail(404, { error: psn ? m.psn_not_found() : m.retro_not_found() });
    case 'changed':
      return fail(404, { error: psn ? m.psn_changed() : m.retro_not_found() });
    case 'expired':
      return fail(410, { error: m.psn_code_expired() });
    case 'provider_taken':
      return fail(409, { error: m.provider_taken() });
    case 'missing_code':
      return fail(409, {
        error: psn
          ? m.psn_code_missing({ code: result.code })
          : m.retro_code_missing({ code: result.code }),
      });
  }
}

const start =
  (provider: BioProvider, field: string): Action =>
  async ({ request, locals }) => {
    const user = requireUser(locals);
    const result = await startBioCheck(user.id, provider, (await request.formData()).get(field));
    if (!result.ok) return failure(provider, result);
  };

const confirm =
  (provider: BioProvider): Action =>
  async ({ locals, cookies }) => {
    const user = requireUser(locals);
    const result = await confirmBioCheck(user.id, provider);
    if (!result.ok) return failure(provider, result);
    if (result.kind === 'merge') {
      saveMerge(cookies, {
        sourceId: result.sourceId,
        targetId: user.id,
        provider,
        providerUserId: result.providerUserId,
      });
      return { success: m.psn_other_profile() };
    }
    return { success: provider === 'PSN' ? m.psn_linked() : m.retro_linked() };
  };

export const bioActions = {
  psnStart: start('PSN', 'onlineId'),
  retroStart: start('RETRO', 'username'),
  psnConfirm: confirm('PSN'),
  retroConfirm: confirm('RETRO'),
  // Les deux formulaires historiques utilisent ce nom d'action.
  psnCancel: async ({ locals }) => {
    await cancelBioCheck(requireUser(locals).id);
  },
} satisfies Actions;
