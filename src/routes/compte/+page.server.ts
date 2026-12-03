import { fail, redirect } from '@sveltejs/kit';
import { themeOf } from '#lib/theme';
import { z } from 'zod';
import { Provider } from '#prisma';
import { syncLinkedAccount, unlinkAccount } from '#lib/server/account-links';
import { equipProfileFrame } from '#lib/server/appearance';
import { profileSchema, updateProfile } from '#lib/server/accounts';
import { requireLogin } from '#lib/server/auth';
import { secureCookie } from '#lib/server/cookies';
import { bioActions } from './bio-actions.server';
import { db } from '#lib/server/db';
import { clearMerge, mergePreview, mergeUsers, readMerge } from '#lib/server/merge';
import { availableProviders } from '#lib/server/providers';
import { destroySession } from '#lib/server/session';
import { grantSiteAchievement } from '#lib/server/site-achievements';
import { leaveClan } from '#lib/server/social';
import { activePartnerLinks, unlinkPartner as removePartnerLink } from '#lib/server/partner-link';
import { activeGrants, revokeGrant } from '#lib/server/oauth-provider';
import { queueAccountDeletion, queueAccountEvent } from '#lib/server/partner-webhooks';
import { forgetPresence } from '#lib/server/presence';
import { pushPublicKey } from '#lib/server/push';
import type { Actions, PageServerLoad } from './$types';
import { m } from '#lib/paraglide/messages';
import { rewardedSeasonStats } from '#lib/server/season';
import { equipProfileTitle } from '#lib/server/titles';

const NOTICES: Record<string, () => string> = {
  provider_taken: m.provider_taken,
};

const MERGE_ERRORS = {
  stale: m.merge_stale,
  sync_running: m.merge_busy,
  provider_conflict: m.merge_blocked,
  clan_choice: m.merge_clan_required,
};

const PROFILE_ERRORS = {
  handle_taken: m.profile_handle_taken,
  avatar_unknown: m.profile_avatar_unknown,
};

const requireUser = (locals: App.Locals) => requireLogin(locals, '/compte');

export const load: PageServerLoad = async ({ locals, url, cookies, depends }) => {
  depends('app:sync');
  const user = requireUser(locals);
  const pendingMerge = readMerge(cookies, user.id);
  await rewardedSeasonStats();

  const [profile, accounts, sessions, pending, merge, earned, partners, oauthApps, titles] =
    await Promise.all([
      db.user.findUniqueOrThrow({
        where: { id: user.id },
        select: {
          displayName: true,
          profileTitle: true,
          handle: true,
          avatarUrl: true,
          avatarMotionUrl: true,
          frame: true,
          frameMotionUrl: true,
          isPublic: true,
          showOnline: true,
          showAdult: true,
          allowProfanity: true,
          pushMessages: true,
          pushInvites: true,
          pushEvents: true,
        },
      }),
      db.linkedAccount.findMany({
        where: { userId: user.id },
        select: {
          id: true,
          provider: true,
          displayName: true,
          avatarUrl: true,
          avatarMotionUrl: true,
          frameUrl: true,
          frameMotionUrl: true,
          syncStatus: true,
          syncError: true,
          lastSyncedAt: true,
          liveCheckedAt: true,
          playtimeHidden: true,
        },
      }),
      db.session.findMany({
        where: { userId: user.id, expiresAt: { gt: new Date() } },
        orderBy: { lastUsedAt: 'desc' },
        select: { id: true, userAgent: true, createdAt: true, lastUsedAt: true },
      }),
      db.psnVerification.findUnique({ where: { userId: user.id } }),
      pendingMerge ? mergePreview(pendingMerge) : null,
      db.userFrame.findMany({ where: { userId: user.id }, select: { frame: true } }),
      activePartnerLinks(user.id),
      activeGrants(user.id),
      db.userTitle.findMany({ where: { userId: user.id }, select: { title: true } }),
    ]);

  const activeCheck = (provider: Provider) =>
    pending?.provider === provider && pending.expiresAt > new Date()
      ? { onlineId: pending.onlineId, code: pending.code }
      : null;

  return {
    profile,
    pushKey: pushPublicKey(),
    frames: earned.map((row) => row.frame),
    titles: titles.map(({ title }) => title),
    merge,
    accounts,
    partners,
    oauthApps,
    sessions: sessions.map((s) => ({ ...s, current: s.id === user.sessionId })),
    providers: availableProviders(),
    psn: activeCheck('PSN'),
    retro: activeCheck('RETRO'),
    welcome: url.searchParams.has('bienvenue'),
    notice: NOTICES[url.searchParams.get('erreur') ?? ''] ?? null,
  };
};

const providerSchema = z.enum(Provider);

export const actions: Actions = {
  profile: async ({ request, locals }) => {
    const user = requireUser(locals);
    const form = await request.formData();
    const parsed = profileSchema.safeParse({
      displayName: form.get('displayName'),
      handle: form.get('handle'),
      avatarUrl: form.get('avatarUrl') ?? undefined,
    });
    if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message });

    const failure = await updateProfile(user.id, parsed.data);
    if (failure) return fail(409, { error: PROFILE_ERRORS[failure]() });
    const { handle, displayName, avatarUrl } = parsed.data;
    if (handle !== user.handle || displayName !== user.displayName) {
      await grantSiteAchievement(user.id, 'stage_name');
    }
    if (avatarUrl !== undefined && (avatarUrl || null) !== user.avatarUrl) {
      await grantSiteAchievement(user.id, 'makeover');
    }
    return { success: m.profile_saved() };
  },

  sync: async ({ request, locals }) => {
    const user = requireUser(locals);
    const provider = providerSchema.safeParse((await request.formData()).get('provider'));
    if (!provider.success) return fail(400, { error: m.account_unknown() });
    const failure = await syncLinkedAccount(user.id, provider.data);
    if (failure === 'not_linked') return fail(404, { error: m.account_not_linked() });
    if (failure === 'busy') return fail(409, { error: m.sync_already() });
    if (failure === 'wait') return fail(429, { error: m.refresh_wait() });
    return { success: m.sync_started() };
  },

  unlink: async ({ request, locals }) => {
    const user = requireUser(locals);
    const provider = providerSchema.safeParse((await request.formData()).get('provider'));
    if (!provider.success) return fail(400, { error: m.account_unknown() });
    const failure = await unlinkAccount(user.id, provider.data);
    if (failure === 'not_linked') return fail(404, { error: m.account_not_linked() });
    if (failure === 'busy') return fail(409, { error: m.sync_wait() });
    if (failure === 'last_login') return fail(409, { error: m.keep_one_login() });
    return { success: m.account_unlinked() };
  },

  /** Retire l'accès d'une application : l'accord et tous ses jetons cessent aussitôt de valoir. */
  revokeApp: async ({ request, locals }) => {
    const user = requireUser(locals);
    const app = String((await request.formData()).get('app') ?? '');
    if (!app) return fail(400, { error: m.account_unknown() });
    await revokeGrant(user.id, app);
    return { success: m.oauth_app_revoked() };
  },

  unlinkPartner: async ({ request, locals }) => {
    const user = requireUser(locals);
    const partner = String((await request.formData()).get('partner') ?? '');
    if (!partner) return fail(400, { error: m.account_unknown() });
    await removePartnerLink(user.id, partner);
    return { success: m.partner_unlinked() };
  },

  merge: async ({ request, locals, cookies }) => {
    const user = requireUser(locals);
    const pending = readMerge(cookies, user.id);
    if (!pending) return fail(410, { error: MERGE_ERRORS.stale() });

    const choice = (await request.formData()).get('clan');
    const failure = await mergeUsers(
      pending,
      choice === 'source' || choice === 'target' ? choice : undefined,
    );
    if (
      failure === 'sync_running' ||
      failure === 'provider_conflict' ||
      failure === 'clan_choice'
    ) {
      return fail(409, { error: MERGE_ERRORS[failure]() });
    }
    clearMerge(cookies);
    if (failure) return fail(410, { error: MERGE_ERRORS[failure]() });
    return { success: m.merge_done() };
  },

  mergeCancel: async ({ cookies }) => {
    clearMerge(cookies);
  },

  frame: async ({ request, locals }) => {
    const user = requireUser(locals);
    const frame = String((await request.formData()).get('frame') ?? '');
    if (!(await equipProfileFrame(user.id, frame))) return fail(403, { error: m.frame_unknown() });
    return { success: m.frame_saved() };
  },

  title: async ({ request, locals }) => {
    const user = requireUser(locals);
    const title = String((await request.formData()).get('title') ?? '');
    if (!(await equipProfileTitle(user.id, title))) return fail(403, { error: m.title_locked() });
    return { success: m.title_saved() };
  },

  visibility: async ({ request, locals }) => {
    const user = requireUser(locals);
    const isPublic = (await request.formData()).get('isPublic') === 'on';
    const { count } = await db.user.updateMany({
      where: { id: user.id, isPublic: !isPublic },
      data: { isPublic },
    });
    if (count) await queueAccountEvent(user.id, 'user.updated');
    forgetPresence();
    return { success: isPublic ? m.profile_public_ok() : m.profile_private_ok() };
  },

  notifications: async ({ request, locals }) => {
    const user = requireUser(locals);
    const form = await request.formData();
    await db.user.update({
      where: { id: user.id },
      data: {
        pushMessages: form.get('messages') === 'on',
        pushInvites: form.get('invites') === 'on',
        pushEvents: form.get('events') === 'on',
      },
    });
    return { success: m.push_saved() };
  },

  presence: async ({ request, locals }) => {
    const user = requireUser(locals);
    const showOnline = (await request.formData()).get('showOnline') === 'on';
    await db.user.update({ where: { id: user.id }, data: { showOnline } });
    forgetPresence();
    return { success: m.online_status_saved() };
  },

  profanity: async ({ request, locals }) => {
    const user = requireUser(locals);
    const allowProfanity = (await request.formData()).get('allowProfanity') === 'on';
    await db.user.update({ where: { id: user.id }, data: { allowProfanity } });
    return { success: allowProfanity ? m.profanity_off() : m.profanity_on() };
  },

  adult: async ({ request, locals }) => {
    const user = requireUser(locals);
    const showAdult = (await request.formData()).get('showAdult') === 'on';
    await db.user.update({ where: { id: user.id }, data: { showAdult } });
    return { success: showAdult ? m.adult_on() : m.adult_off() };
  },

  theme: async ({ request, cookies }) => {
    const theme = themeOf((await request.formData()).get('theme'));
    cookies.set('pa_theme', theme, {
      ...secureCookie,
      path: '/',
      httpOnly: false,
      maxAge: 60 * 60 * 24 * 365,
    });
  },

  revokeSession: async ({ request, locals }) => {
    const user = requireUser(locals);
    const id = String((await request.formData()).get('id'));
    await db.session.deleteMany({ where: { id, userId: user.id, NOT: { id: user.sessionId } } });
    return { success: m.session_revoked() };
  },

  revokeOthers: async ({ locals }) => {
    const user = requireUser(locals);
    const { count } = await db.session.deleteMany({
      where: { userId: user.id, NOT: { id: user.sessionId } },
    });
    return { success: m.count_sessions_closed({ count }) };
  },

  ...bioActions,

  delete: async ({ request, locals, cookies }) => {
    const user = requireUser(locals);
    if ((await request.formData()).get('confirmation') !== user.handle) {
      return fail(400, { error: m.delete_account_confirm() });
    }
    await db.psnVerification.deleteMany({ where: { userId: user.id } });
    await leaveClan(user.id);
    // Avant la suppression : après, plus rien ne dit quels partenaires suivaient ce joueur.
    await queueAccountDeletion(user.id);
    await db.$transaction([
      // Une discussion à deux ne survit pas à l'un des deux : elle resterait orpheline.
      db.conversation.deleteMany({
        where: { directKey: { not: null }, members: { some: { userId: user.id } } },
      }),
      db.user.delete({ where: { id: user.id } }),
    ]);
    // En dernier : si la suppression échoue, le joueur reste connecté et peut réessayer.
    await destroySession(cookies);
    redirect(303, '/');
  },
};
