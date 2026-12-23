import { fail } from '@sveltejs/kit';
import { FeedbackArea } from '#prisma';
import { z } from 'zod';
import { requireLogin } from '#lib/server/auth';
import { deleteFeedback, myFeedback, submitFeedback } from '#lib/server/feedback';
import { rateLimit } from '#lib/server/rate-limit';
import { m } from '#lib/paraglide/messages';
import type { Actions, PageServerLoad } from './$types';

const PER_HOUR = 5;

const requireUser = (locals: App.Locals) => requireLogin(locals, '/retours');

const feedback = z.object({
  kind: z.enum(['BUG', 'IDEA']),
  area: z.enum(FeedbackArea),
  content: z
    .string()
    .trim()
    .min(10, { error: () => m.too_short() })
    .max(4_000),
});

export const load: PageServerLoad = async ({ locals }) => ({
  sent: await myFeedback(requireUser(locals).id),
});

export const actions: Actions = {
  send: async ({ request, locals }) => {
    const user = requireUser(locals);
    const parsed = feedback.safeParse(Object.fromEntries(await request.formData()));
    if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message });
    if (!rateLimit(`retour:${user.id}`, PER_HOUR, 3_600_000)) {
      return fail(429, { error: m.too_fast() });
    }

    await submitFeedback(user, parsed.data, request.headers.get('user-agent') ?? undefined);
    return { success: m.feedback_sent() };
  },

  delete: async ({ request, locals }) => {
    const user = requireUser(locals);
    const id = String((await request.formData()).get('id') ?? '');
    if (!(await deleteFeedback(user.id, id))) return fail(404, { error: m.feedback_not_found() });
    return { success: m.feedback_deleted() };
  },
};
