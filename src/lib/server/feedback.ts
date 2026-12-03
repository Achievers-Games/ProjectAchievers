import type { FeedbackArea, FeedbackKind, FeedbackStatus } from '#prisma';
import { feedbackAreaLabel } from '#lib/feedback';
import { logger } from '#lib/logger';
import { m } from '#lib/paraglide/messages';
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
    select: { id: true, kind: true, area: true, status: true, content: true, createdAt: true },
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
  const admins = await db.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } });
  for (const admin of admins) {
    notify(admin.id, 'event', `retour:${created.id}`, (locale) => ({
      title:
        input.kind === 'BUG' ? m.feedback_bug({}, { locale }) : m.feedback_idea({}, { locale }),
      body: `${feedbackAreaLabel(input.area)} · ${user.displayName} : ${input.content.slice(0, 100)}`,
      url: '/moderation',
    }));
  }
  if (inboxReady()) {
    // Le retour est déjà enregistré : un mail en échec ne doit pas le faire paraître perdu.
    const label = input.kind === 'BUG' ? 'Bug' : 'Idée';
    const area = feedbackAreaLabel(input.area);
    const name = user.displayName.replace(/[\r\n]+/g, ' ');
    const link = `${env().ORIGIN}/moderation`;
    void sendMail({
      to: inbox()!,
      subject: `[Retour] ${label} · ${area} — ${name}`,
      text: `${input.content}\n\n— ${name}\n${link}`,
      html: `<p>${escapeHtml(input.content).replace(/\n/g, '<br>')}</p><p>— ${escapeHtml(name)}</p><p><a href="${link}">Voir dans la modération</a></p>`,
    }).catch((cause) => log.error('Mail du retour :', cause));
  }
}

/** La boîte des retours vue par la modération : les nouveaux d'abord. */
export const recentFeedback = () =>
  db.feedback.findMany({
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    take: 100,
    select: {
      id: true,
      kind: true,
      area: true,
      status: true,
      content: true,
      userAgent: true,
      createdAt: true,
      user: { select: { handle: true, displayName: true } },
    },
  });

export async function setFeedbackStatus(id: string, status: FeedbackStatus) {
  await db.feedback.updateMany({ where: { id }, data: { status } });
}
