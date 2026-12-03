import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { setPushPreferences } from '#lib/server/account-settings';
import { isPushEndpoint, removePushSubscription, savePushSubscription } from '#lib/server/push';
import { getLocale } from '#lib/paraglide/runtime';
import { m } from '#lib/paraglide/messages';
import type { RequestHandler } from './$types';

const endpoint = z.url().max(1_000).refine(isPushEndpoint);

const subscription = z.object({
  endpoint,
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

export const POST: RequestHandler = async ({ locals, request }) => {
  const user = locals.user;
  if (!user) error(401, m.login_required());
  const parsed = subscription.safeParse(await request.json().catch(() => null));
  if (!parsed.success) error(400, m.action_failed());

  await savePushSubscription(user, parsed.data.endpoint, parsed.data.keys, getLocale());
  return new Response(null, { status: 204 });
};

const preferences = z.object({
  messages: z.boolean(),
  invites: z.boolean(),
  events: z.boolean(),
});

export const PATCH: RequestHandler = async ({ locals, request }) => {
  const user = locals.user;
  if (!user) error(401, m.login_required());
  const parsed = preferences.safeParse(await request.json().catch(() => null));
  if (!parsed.success) error(400, m.action_failed());
  await setPushPreferences(user.id, parsed.data);
  return new Response(null, { status: 204 });
};

export const DELETE: RequestHandler = async ({ locals, request }) => {
  const user = locals.user;
  if (!user) error(401, m.login_required());
  const parsed = z.object({ endpoint }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) error(400, m.action_failed());
  await removePushSubscription(user.id, parsed.data.endpoint);
  return new Response(null, { status: 204 });
};
