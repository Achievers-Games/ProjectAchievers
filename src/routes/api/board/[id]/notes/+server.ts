import { json } from '@sveltejs/kit';
import { addNote, boardId, boardMember, noteInput, readBody } from '#lib/server/board';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
  const member = await boardMember(event);
  const { text } = await readBody(event, noteInput);
  return json(await addNote(boardId(event.params.id), text, member), { status: 201 });
};
