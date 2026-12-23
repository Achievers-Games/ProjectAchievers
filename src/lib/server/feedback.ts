import type { FeedbackArea, FeedbackKind, FeedbackStatus } from '#prisma';
import { feedbackAreaLabel } from '#lib/feedback';
import { logger } from '#lib/logger';
import { m } from '#lib/paraglide/messages';
import { boardChanged } from './board-revision';
import { db } from './db';
import { escapeHtml, inbox, inboxReady, sendMail } from './email';
import { env } from './env';
import { notify } from './push';

const log = logger('Retours');

/** Les retours envoyés par le joueur, les plus récents d'abord. */
export const myFeedback = (userId: string) =>
  db.feedback.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: {
      id: true,
      kind: true,
      area: true,
      status: true,
      content: true,
      reply: true,
      createdAt: true,
    },
  });

/** Enregistre un retour, puis prévient les administrateurs par notification et par mail. */
export async function submitFeedback(
  user: { id: string; displayName: string },
  input: { kind: FeedbackKind; area: FeedbackArea; content: string },
  userAgent: string | undefined,
) {
  const created = await db.feedback.create({
    data: { ...input, userId: user.id, userAgent: userAgent?.slice(0, 255) },
  });
  boardChanged();
  const admins = await db.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } });
  for (const admin of admins) {
    notify(admin.id, 'event', `retour:${created.id}`, (locale) => ({
      title:
        input.kind === 'BUG' ? m.feedback_bug({}, { locale }) : m.feedback_idea({}, { locale }),
      body: `${feedbackAreaLabel(input.area)} · ${user.displayName} : ${input.content.slice(0, 100)}`,
      url: '/moderation/board?vue=retours',
    }));
  }
  if (inboxReady()) {
    // Le retour est déjà enregistré : un mail en échec ne doit pas le faire paraître perdu.
    const label = input.kind === 'BUG' ? 'Bug' : 'Idée';
    const area = feedbackAreaLabel(input.area);
    const name = user.displayName.replace(/[\r\n]+/g, ' ');
    const link = `${env().ORIGIN}/moderation/board?vue=retours`;
    void sendMail({
      to: inbox()!,
      subject: `[Retour] ${label} · ${area} — ${name}`,
      text: `${input.content}\n\n— ${name}\n${link}`,
      html: `<p>${escapeHtml(input.content).replace(/\n/g, '<br>')}</p><p>— ${escapeHtml(name)}</p><p><a href="${link}">Voir dans la modération</a></p>`,
    }).catch((cause) => log.error('Mail du retour :', cause));
  }
}

/**
 * Un joueur retire un de ses retours, trié ou non. La tâche qui en est née reste au board : le
 * travail continue, et son journal dit pourquoi le retour n'y est plus.
 */
export async function deleteFeedback(userId: string, id: string) {
  const deleted = await db.$transaction(async (tx) => {
    const own = await tx.feedback.findFirst({ where: { id, userId }, select: { taskId: true } });
    if (!own) return false;
    const { count } = await tx.feedback.deleteMany({ where: { id, userId } });
    if (!count) return false;
    if (own.taskId !== null) {
      await tx.boardEntry.create({
        data: {
          taskId: own.taskId,
          author: 'Retours',
          kind: 'NOTE',
          text: 'Le joueur a supprimé son retour.',
        },
      });
    }
    return true;
  });
  if (deleted) boardChanged();
  return deleted;
}

/** Les retours que personne n'a encore triés. */
export const newFeedbackCount = () => db.feedback.count({ where: { status: 'NEW' } });

/** Longueur maximale d'une réponse de la modération. */
export const FEEDBACK_REPLY_MAX = 1000;

/**
 * Change le statut d'un retour. Une réponse, si la modération en écrit une, est gardée pour le
 * joueur et lui est annoncée : il sait pourquoi son retour est refusé sans avoir à le demander.
 */
export async function setFeedbackStatus(id: string, status: FeedbackStatus, reply?: string) {
  const text = reply?.trim().slice(0, FEEDBACK_REPLY_MAX) || undefined;
  const { count } = await db.feedback.updateMany({
    where: { id },
    data: { status, ...(text ? { reply: text } : {}) },
  });
  if (count) boardChanged();
  if (!count || !text) return;
  const { userId } = await db.feedback.findUniqueOrThrow({
    where: { id },
    select: { userId: true },
  });
  notify(userId, 'event', `retour-reponse:${id}`, (locale) => ({
    title: m.feedback_reply_push({}, { locale }),
    body: text.slice(0, 140),
    url: '/retours',
  }));
}
