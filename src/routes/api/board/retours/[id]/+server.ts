import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { FEEDBACK_STATUSES } from '#lib/feedback';
import { boardMember, linkFeedback, pageOnly, readBody } from '#lib/server/board';
import { FEEDBACK_REPLY_MAX, setFeedbackStatus } from '#lib/server/feedback';
import type { RequestHandler } from './$types';

const body = z.union([
  z.object({ taskId: z.number().int().positive().max(2_147_483_647) }),
  z.object({
    status: z.enum(FEEDBACK_STATUSES),
    reply: z.string().max(FEEDBACK_REPLY_MAX).optional(),
  }),
]);

/** Relie un retour à une tâche, ou change son statut : le joueur, lui, voit ce statut. */
export const PATCH: RequestHandler = async (event) => {
  const member = await boardMember(event);
  const change = await readBody(event, body);
  if ('taskId' in change) {
    await linkFeedback(event.params.id, change.taskId);
  } else {
    pageOnly(member);
    await setFeedbackStatus(event.params.id, change.status, change.reply);
  }
  return json({ saved: true });
};
