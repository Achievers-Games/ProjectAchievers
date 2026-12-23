// Tests sur un vrai PostgreSQL : `npm run dev:db` ou le service de la CI.
import 'dotenv/config';
import type { RequestEvent } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveIdentity } from './accounts';
import {
  boardMember,
  changeTask,
  createTask,
  createToken,
  deleteTask,
  linkFeedback,
  pageOnly,
  publish,
  readBoard,
  readTask,
  taskChange,
  taskInput,
  type BoardMember,
} from './board';
import { db } from './db';
import { identity, PREFIX, setupIntegration } from './test-helpers';

setupIntegration();

let member: BoardMember;
let other: BoardMember;

async function person(role: 'USER' | 'MODERATOR') {
  const result = await resolveIdentity(identity(), null);
  if (!result.ok) throw new Error('compte non créé');
  const user = await db.user.update({ where: { id: result.userId }, data: { role } });
  return { id: user.id, name: user.displayName, claude: false };
}
const add = (input: object = {}, as = member) =>
  createTask(taskInput.parse({ title: `${PREFIX} tâche`, ...input }), as);
const change = (id: number, input: object, as = member) =>
  changeTask(id, taskChange.parse(input), as);
const feedback = async () =>
  (
    await db.feedback.create({
      data: { userId: other.id, kind: 'BUG', content: 'Le bouton plante.' },
    })
  ).id;
const statusOf = async (id: string) =>
  (await db.feedback.findUniqueOrThrow({ where: { id } })).status;
const event = (token?: string, user: object | null = null) =>
  ({
    request: new Request('http://localhost/api/board', {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    }),
    locals: { user },
    getClientAddress: () => PREFIX,
  }) as unknown as RequestEvent;

beforeAll(async () => {
  member = await person('MODERATOR');
  other = await person('MODERATOR');
});
afterAll(() => db.boardTask.deleteMany({ where: { title: { startsWith: PREFIX } } }));

describe('board', () => {
  it('suit une tâche et tient son journal', async () => {
    const task = await add();
    expect(task).toMatchObject({ status: 'BACKLOG', type: 'FEATURE', assignee: null });
    const taken = await change(task.id, { status: 'DOING', assignee: 'moi', ifFree: true });
    expect(taken.assignee?.displayName).toBe(member.name);
    expect(taken.entries.map(({ kind, text }) => [kind, text])).toEqual([
      ['STATUS', 'BACKLOG'],
      ['STATUS', 'DOING'],
      ['ASSIGNEE', member.name],
    ]);
    await expect(
      change(task.id, { status: 'DOING', assignee: 'moi', ifFree: true }, other),
    ).rejects.toMatchObject({ status: 409 });
    // Un champ absent ne change pas.
    expect(await change(task.id, { title: `${PREFIX} autre` })).toMatchObject({
      status: 'DOING',
      details: '',
    });
    await expect(change(task.id, { assignee: 'inconnu' })).rejects.toMatchObject({ status: 400 });
    expect(taskInput.safeParse({ title: 'x', link: 'javascript:alert(1)' }).success).toBe(false);
  });

  it('fait avancer le retour relié avec sa tâche', async () => {
    const id = await feedback();
    const task = await add({ feedbackId: id });
    expect(await statusOf(id)).toBe('PLANNED');
    await expect(linkFeedback(id, task.id)).rejects.toMatchObject({ status: 409 });
    await change(task.id, { status: 'DONE' });
    expect(await statusOf(id)).toBe('DONE');
    await change(task.id, { status: 'DOING' });
    expect(await statusOf(id)).toBe('PLANNED');
    await deleteTask(task.id);
    expect(await statusOf(id)).toBe('NEW');
    // Une tâche refusée ne laisse rien derrière elle.
    const before = await db.boardTask.count();
    await expect(add({ feedbackId: 'inconnu' })).rejects.toMatchObject({ status: 404 });
    expect(await db.boardTask.count()).toBe(before);
  });

  it('valide une seule fois par commit les tâches en review', async () => {
    const [waiting, started] = [await add({ status: 'REVIEW' }), await add({ status: 'DOING' })];
    const commits = [{ sha: 'a'.repeat(40), tasks: [waiting.id, started.id, 2_000_000_000] }];
    expect(await publish({ commits })).toEqual([waiting.id]);
    expect((await readTask(started.id, member)).status).toBe('DOING');
    await change(waiting.id, { status: 'REVIEW' });
    expect(await publish({ commits })).toEqual([]);
    expect(await publish({ commits: [{ sha: 'b'.repeat(40), tasks: [waiting.id] }] })).toEqual([
      waiting.id,
    ]);
  });

  it('ouvre le board à l’équipe et à ses Claude seulement', async () => {
    await expect(boardMember(event())).rejects.toMatchObject({ status: 401 });
    await expect(boardMember(event(undefined, { role: 'USER' }))).rejects.toMatchObject({
      status: 404,
    });
    await expect(boardMember(event('pab_faux'))).rejects.toMatchObject({ status: 401 });

    const { token } = await createToken(member.id, 'PC');
    const claude = await boardMember(event(token));
    expect(claude).toEqual({ ...member, claude: true });
    expect(() => pageOnly(claude)).toThrow();
    await feedback();
    const seen = await readBoard(claude);
    // Claude trie les retours sans savoir de qui ils viennent, et ne voit pas les accès.
    expect(seen.feedback[0]).not.toHaveProperty('user');
    expect(seen.tokens).toEqual([]);
    expect((await readBoard(member)).tokens).toMatchObject([{ name: 'PC' }]);

    await db.user.update({ where: { id: member.id }, data: { role: 'USER' } });
    await expect(boardMember(event(token))).rejects.toMatchObject({ status: 401 });
    await db.user.update({ where: { id: member.id }, data: { role: 'MODERATOR' } });
  });
});
