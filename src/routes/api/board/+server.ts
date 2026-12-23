import { json } from '@sveltejs/kit';
import { boardMember, createTask, readBoard, readBody, taskInput } from '#lib/server/board';
import { boardRevision } from '#lib/server/board-revision';
import type { RequestHandler } from './$types';

/** Le board entier, ou rien s'il n'a pas bougé depuis `rev`. */
export const GET: RequestHandler = async (event) => {
  const member = await boardMember(event);
  const revision = boardRevision();
  if (event.url.searchParams.get('rev') === String(revision)) {
    return json({ revision, unchanged: true });
  }
  return json(await readBoard(member));
};

export const POST: RequestHandler = async (event) => {
  const member = await boardMember(event);
  return json(await createTask(await readBody(event, taskInput), member), { status: 201 });
};
