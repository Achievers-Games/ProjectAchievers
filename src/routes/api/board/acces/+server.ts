import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { boardMember, createToken, pageOnly, readBody } from '#lib/server/board';
import type { RequestHandler } from './$types';

const body = z.object({ name: z.string().trim().min(1).max(60) });

/** Crée l'accès d'un Claude : le code n'est renvoyé que cette fois. */
export const POST: RequestHandler = async (event) => {
  const member = await boardMember(event);
  pageOnly(member);
  const { name } = await readBody(event, body);
  return json(await createToken(member.id, name), { status: 201 });
};
