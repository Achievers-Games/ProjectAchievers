import { json } from '@sveltejs/kit';
import {
  boardId,
  boardMember,
  changeTask,
  deleteTask,
  pageOnly,
  readBody,
  readTask,
  taskChange,
} from '#lib/server/board';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
  const member = await boardMember(event);
  return json(await readTask(boardId(event.params.id), member));
};

export const PATCH: RequestHandler = async (event) => {
  const member = await boardMember(event);
  const id = boardId(event.params.id);
  return json(await changeTask(id, await readBody(event, taskChange), member));
};

export const DELETE: RequestHandler = async (event) => {
  pageOnly(await boardMember(event));
  await deleteTask(boardId(event.params.id));
  return json({ deleted: true });
};
