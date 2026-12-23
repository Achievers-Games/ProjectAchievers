import { json } from '@sveltejs/kit';
import { boardMember, deleteToken, pageOnly } from '#lib/server/board';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = async (event) => {
  const member = await boardMember(event);
  pageOnly(member);
  await deleteToken(member.id, event.params.id);
  return json({ deleted: true });
};
