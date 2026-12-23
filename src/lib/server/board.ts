import { error, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type { BoardStatus, Prisma } from '#prisma';
import { BOARD_PRIORITIES, BOARD_STATUSES, BOARD_TYPES } from '#lib/board';
import { boardChanged, boardRevision } from './board-revision';
import { clientAddress } from './client-address';
import { randomToken, sha256 } from './crypto';
import { db } from './db';
import { isRateLimited, rateLimit } from './rate-limit';

const TOKEN_PREFIX = 'pab_';
const TOKENS_MAX = 10;
const FAILED_LIMIT = 20;
const MINUTE = 60_000;
/** L'auteur, dans le journal, d'une validation faite par la mise en ligne. */
const DEPLOY = 'Mise en ligne';

/** Une personne de l'équipe, ou le Claude qui travaille pour elle. */
export interface BoardMember {
  id: string;
  name: string;
  claude: boolean;
}

const bearer = (event: RequestEvent) =>
  /^Bearer (\S+)$/.exec(event.request.headers.get('authorization') ?? '')?.[1];

/**
 * Qui parle au board : la session d'un modérateur, ou l'accès qu'il a créé pour son Claude. Le rôle
 * est relu à chaque appel : un accès ne survit pas au départ de l'équipe.
 */
export async function boardMember(event: RequestEvent): Promise<BoardMember> {
  if (!event.request.headers.has('authorization')) {
    const { user } = event.locals;
    if (!user) error(401, 'Connecte-toi pour ouvrir le board.');
    if (user.role === 'USER') error(404, 'Introuvable.');
    return { id: user.id, name: user.displayName, claude: false };
  }
  const failures = `board-echec:${clientAddress(event)}`;
  if (isRateLimited(failures, FAILED_LIMIT)) error(429, 'Trop d’essais, réessaie dans une minute.');
  const token = bearer(event);
  const access = token?.startsWith(TOKEN_PREFIX)
    ? await db.boardToken.findUnique({
        where: { hash: sha256(token) },
        select: {
          id: true,
          lastUsedAt: true,
          user: { select: { id: true, displayName: true, role: true } },
        },
      })
    : null;
  if (!access || access.user.role === 'USER') {
    rateLimit(failures, FAILED_LIMIT, MINUTE);
    error(401, 'Accès refusé : crées-en un nouveau sur la page du board.');
  }
  await db.boardToken.update({ where: { id: access.id }, data: { lastUsedAt: new Date() } });
  // Premier usage : la page peut afficher « Claude connecté ».
  if (!access.lastUsedAt) boardChanged();
  return { id: access.user.id, name: access.user.displayName, claude: true };
}

/** Supprimer, répondre à un joueur et créer un accès restent des gestes de la personne. */
export function pageOnly(member: BoardMember) {
  if (member.claude) error(403, 'À faire sur la page du board.');
}

/** Le corps JSON d'une requête, vérifié : la première erreur est renvoyée telle quelle. */
export async function readBody<T>(event: RequestEvent, schema: z.ZodType<T>): Promise<T> {
  if (event.request.headers.get('content-type')?.split(';')[0] !== 'application/json') error(415);
  const parsed = schema.safeParse(await event.request.json().catch(() => null));
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  error(400, `${issue?.path.join('.') || 'Requête'} : ${issue?.message ?? 'valeur refusée'}`);
}

export const boardId = (value: string | undefined) => {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) error(404, 'Tâche introuvable.');
  return id;
};

const fields = {
  title: z.string().trim().min(1).max(140),
  details: z.string().trim().max(8000),
  type: z.enum(BOARD_TYPES),
  priority: z.enum(BOARD_PRIORITIES),
  status: z.enum(BOARD_STATUSES),
  /** Le pseudo d'une personne de l'équipe, « moi », ou personne. */
  assignee: z.string().trim().max(60).nullable(),
  link: z.union([
    z.literal('').transform(() => null),
    z.null(),
    z
      .string()
      .trim()
      .max(500)
      .regex(/^https:\/\/\S+$/, 'adresse https:// attendue'),
  ]),
};
export const taskInput = z.object({
  ...fields,
  details: fields.details.default(''),
  type: fields.type.default('FEATURE'),
  priority: fields.priority.default('NORMAL'),
  status: fields.status.default('BACKLOG'),
  assignee: fields.assignee.default(null),
  link: fields.link.default(null),
  feedbackId: z.string().max(64).optional(),
});
export const taskChange = z
  .object(fields)
  .partial()
  /** Prendre une tâche échoue si quelqu'un d'autre l'a déjà en main. */
  .extend({ ifFree: z.boolean().optional() });
export const noteInput = z.object({ text: z.string().trim().min(1).max(4000) });

const team = () =>
  db.user.findMany({
    where: { role: { not: 'USER' } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, handle: true, displayName: true },
  });

async function assigneeId(asked: string | null, member: BoardMember) {
  if (asked === null || asked === '') return null;
  if (asked === 'moi') return member.id;
  const found = (await team()).find((person) => person.handle === asked);
  if (!found) error(400, `« ${asked} » ne fait pas partie de l’équipe.`);
  return found.id;
}

const TASK = {
  id: true,
  title: true,
  details: true,
  type: true,
  priority: true,
  status: true,
  link: true,
  createdAt: true,
  updatedAt: true,
  assignee: { select: { handle: true, displayName: true } },
} satisfies Prisma.BoardTaskSelect;

/** Claude trie les retours sans savoir de qui ils viennent : il n'en a pas besoin. */
const feedbackSelect = (member: BoardMember) =>
  ({
    id: true,
    kind: true,
    area: true,
    status: true,
    content: true,
    reply: true,
    userAgent: true,
    createdAt: true,
    taskId: true,
    user: member.claude ? false : { select: { handle: true, displayName: true } },
  }) satisfies Prisma.FeedbackSelect;

export async function readBoard(member: BoardMember) {
  // Lue avant les tâches : une écriture pendant la lecture redonnera une relecture, pas un oubli.
  const revision = boardRevision();
  const [people, tasks, feedback, tokens] = await Promise.all([
    team(),
    db.boardTask.findMany({
      orderBy: { updatedAt: 'desc' },
      select: { ...TASK, _count: { select: { entries: { where: { kind: 'NOTE' } } } } },
    }),
    db.feedback.findMany({
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 200,
      select: feedbackSelect(member),
    }),
    member.claude
      ? []
      : db.boardToken.findMany({
          where: { userId: member.id },
          orderBy: { createdAt: 'asc' },
          select: { id: true, name: true, createdAt: true, lastUsedAt: true },
        }),
  ]);
  return {
    revision,
    me: people.find((person) => person.id === member.id)?.handle ?? '',
    team: people.map(({ handle, displayName }) => ({ handle, displayName })),
    tasks: tasks.map(({ _count, ...task }) => ({ ...task, notes: _count.entries })),
    feedback,
    tokens,
  };
}

export async function readTask(id: number, member: BoardMember) {
  const task = await db.boardTask.findUnique({
    where: { id },
    select: {
      ...TASK,
      entries: {
        orderBy: { id: 'asc' },
        select: { id: true, author: true, claude: true, kind: true, text: true, createdAt: true },
      },
      feedback: { orderBy: { createdAt: 'asc' }, select: feedbackSelect(member) },
    },
  });
  return task ?? error(404, `Tâche ${id} introuvable.`);
}

/** Le joueur suit son retour : il est « prévu » tant que la tâche vit, « fait » quand elle l'est. */
const feedbackStatus = (status: BoardStatus) => (status === 'DONE' ? 'DONE' : 'PLANNED');

/** Relie un retour à une tâche ; un retour déjà relié ne change pas de tâche sans le dire. */
async function attach(tx: Prisma.TransactionClient, feedbackId: string, taskId: number) {
  const task = await tx.boardTask.findUnique({ where: { id: taskId }, select: { status: true } });
  if (!task) error(404, `Tâche ${taskId} introuvable.`);
  const { count } = await tx.feedback.updateMany({
    where: { id: feedbackId, taskId: null },
    data: { taskId, status: feedbackStatus(task.status) },
  });
  if (count) return;
  const found = await tx.feedback.findUnique({ where: { id: feedbackId } });
  if (!found) error(404, 'Retour introuvable.');
  error(409, `Ce retour est déjà relié à la tâche ${found.taskId}.`);
}

export async function linkFeedback(feedbackId: string, taskId: number) {
  await db.$transaction((tx) => attach(tx, feedbackId, taskId));
  boardChanged();
}

const entry = (member: BoardMember, kind: 'STATUS' | 'ASSIGNEE' | 'NOTE', text: string) => ({
  author: member.name,
  claude: member.claude,
  kind,
  text,
});

export async function createTask(input: z.output<typeof taskInput>, member: BoardMember) {
  const { assignee, feedbackId, ...data } = input;
  const owner = await assigneeId(assignee, member);
  const id = await db.$transaction(async (tx) => {
    const task = await tx.boardTask.create({
      data: {
        ...data,
        assigneeId: owner,
        entries: { create: entry(member, 'STATUS', data.status) },
      },
    });
    if (feedbackId) await attach(tx, feedbackId, task.id);
    return task.id;
  });
  boardChanged();
  return readTask(id, member);
}

export async function changeTask(
  id: number,
  change: z.output<typeof taskChange>,
  member: BoardMember,
) {
  const { assignee, ifFree, ...data } = change;
  const owner = assignee === undefined ? undefined : await assigneeId(assignee, member);
  await db.$transaction(async (tx) => {
    // Verrouillée : deux Claude qui prennent la même tâche au même instant passent l'un après l'autre.
    await tx.$queryRaw`SELECT id FROM "BoardTask" WHERE id = ${id} FOR UPDATE`;
    const before = await tx.boardTask.findUnique({
      where: { id },
      include: { assignee: { select: { displayName: true } } },
    });
    if (!before) error(404, `Tâche ${id} introuvable.`);
    if (
      ifFree &&
      before.assigneeId &&
      before.assigneeId !== member.id &&
      (before.status === 'DOING' || before.status === 'REVIEW')
    ) {
      error(409, `${before.assignee?.displayName} s’occupe déjà de la tâche ${id}.`);
    }
    const after = await tx.boardTask.update({
      where: { id },
      data: { ...data, assigneeId: owner },
      include: { assignee: { select: { displayName: true } } },
    });
    const entries = [];
    if (after.status !== before.status) entries.push(entry(member, 'STATUS', after.status));
    if (after.assigneeId !== before.assigneeId) {
      entries.push(entry(member, 'ASSIGNEE', after.assignee?.displayName ?? ''));
    }
    await tx.boardEntry.createMany({ data: entries.map((item) => ({ ...item, taskId: id })) });
    if (after.status !== before.status) await followTask(tx, id, after.status);
  });
  boardChanged();
  return readTask(id, member);
}

/** Les retours reliés suivent leur tâche, sauf ceux refusés à la main. */
const followTask = (tx: Prisma.TransactionClient, taskId: number, status: BoardStatus) =>
  tx.feedback.updateMany({
    where: { taskId, status: { not: 'DECLINED' } },
    data: { status: feedbackStatus(status) },
  });

export async function addNote(id: number, text: string, member: BoardMember) {
  await readTask(id, member);
  await db.boardTask.update({
    where: { id },
    data: { updatedAt: new Date(), entries: { create: entry(member, 'NOTE', text) } },
  });
  boardChanged();
  return readTask(id, member);
}

/** Supprime une tâche ; ses retours encore prévus reviennent à trier. */
export async function deleteTask(id: number) {
  await db.$transaction([
    db.feedback.updateMany({ where: { taskId: id, status: 'PLANNED' }, data: { status: 'NEW' } }),
    db.boardTask.deleteMany({ where: { id } }),
  ]);
  boardChanged();
}

/** L'accès du Claude d'une personne, montré une seule fois. */
export async function createToken(userId: string, name: string) {
  if ((await db.boardToken.count({ where: { userId } })) >= TOKENS_MAX) {
    error(409, `${TOKENS_MAX} accès au plus : retires-en un.`);
  }
  const token = TOKEN_PREFIX + randomToken();
  const { id } = await db.boardToken.create({ data: { userId, name, hash: sha256(token) } });
  boardChanged();
  return { id, token };
}

export async function deleteToken(userId: string, id: string) {
  await db.boardToken.deleteMany({ where: { id, userId } });
  boardChanged();
}

export const publicationInput = z.object({
  commits: z
    .array(
      z.object({
        sha: z.string().regex(/^[0-9a-f]{40}$/),
        tasks: z.array(z.number().int().positive().max(2_147_483_647)).max(50),
      }),
    )
    .max(200),
});

/**
 * Valide les tâches en review citées par un commit arrivé en ligne. Le commit est noté dans le
 * journal : une tâche rouverte ensuite n'est pas validée une seconde fois par le même commit.
 */
export async function publish({ commits }: z.output<typeof publicationInput>) {
  const validated: number[] = [];
  for (const { sha, tasks } of commits) {
    const text = `En ligne avec le commit ${sha.slice(0, 10)}`;
    for (const taskId of new Set(tasks)) {
      const done = await db.$transaction(async (tx) => {
        const { count } = await tx.boardTask.updateMany({
          where: { id: taskId, status: 'REVIEW', entries: { none: { author: DEPLOY, text } } },
          data: { status: 'DONE' },
        });
        if (!count) return false;
        await tx.boardEntry.createMany({
          data: [
            { taskId, author: DEPLOY, kind: 'STATUS', text: 'DONE' },
            { taskId, author: DEPLOY, kind: 'NOTE', text },
          ],
        });
        await followTask(tx, taskId, 'DONE');
        return true;
      });
      if (done) validated.push(taskId);
    }
  }
  if (validated.length) boardChanged();
  return validated;
}
