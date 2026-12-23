import { error, json } from '@sveltejs/kit';
import { publicationInput, publish, readBody } from '#lib/server/board';
import { isDeployAction } from '#lib/server/github-actions';
import type { RequestHandler } from './$types';

/** Appelée par la GitHub Action de mise en ligne : valide les tâches citées par ses commits. */
export const POST: RequestHandler = async (event) => {
  const token = /^Bearer (\S+)$/.exec(event.request.headers.get('authorization') ?? '')?.[1];
  if (!token || !(await isDeployAction(token))) error(401, 'Jeton GitHub refusé.');
  return json({ validated: await publish(await readBody(event, publicationInput)) });
};
