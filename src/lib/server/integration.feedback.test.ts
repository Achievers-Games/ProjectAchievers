// Tests sur un vrai PostgreSQL : `npm run dev:db` ou le service de la CI.
import 'dotenv/config';
import { describe, expect, it } from 'vitest';
import { resolveIdentity } from './accounts';
import { db } from './db';
import { deleteFeedback, myFeedback, setFeedbackStatus } from './feedback';
import { identity, setupIntegration } from './test-helpers';

setupIntegration();

async function feedback() {
  const result = await resolveIdentity(identity(), null);
  if (!result.ok) throw new Error('compte non créé');
  const created = await db.feedback.create({
    data: { userId: result.userId, kind: 'IDEA', content: 'Un mode sombre plus sombre.' },
  });
  return { userId: result.userId, id: created.id };
}

describe('réponse aux retours', () => {
  it('garde le motif d’un refus pour le joueur', async () => {
    const { userId, id } = await feedback();
    await setFeedbackStatus(id, 'DECLINED', '  Déjà prévu dans les réglages.  ');
    expect(await myFeedback(userId)).toMatchObject([
      { id, status: 'DECLINED', reply: 'Déjà prévu dans les réglages.' },
    ]);
  });

  it('ne touche pas à la réponse quand seul le statut change', async () => {
    const { userId, id } = await feedback();
    await setFeedbackStatus(id, 'DECLINED', 'Hors sujet.');
    await setFeedbackStatus(id, 'PLANNED');
    await setFeedbackStatus(id, 'PLANNED', '   ');
    expect(await myFeedback(userId)).toMatchObject([{ status: 'PLANNED', reply: 'Hors sujet.' }]);
  });
});

describe('suppression par le joueur', () => {
  it('retire le sien, jamais celui d’un autre', async () => {
    const mine = await feedback();
    const other = await feedback();
    expect(await deleteFeedback(mine.userId, other.id)).toBe(false);
    expect(await deleteFeedback(mine.userId, mine.id)).toBe(true);
    expect(await deleteFeedback(mine.userId, mine.id)).toBe(false);
    expect(await myFeedback(mine.userId)).toEqual([]);
    expect(await myFeedback(other.userId)).toHaveLength(1);
  });

  it('garde la tâche née du retour, et le note dans son journal', async () => {
    const { userId, id } = await feedback();
    const task = await db.boardTask.create({
      data: { title: 'zz-test retour supprimé', feedback: { connect: { id } } },
    });
    try {
      expect(await deleteFeedback(userId, id)).toBe(true);
      expect(
        await db.boardTask.findUnique({
          where: { id: task.id },
          select: {
            status: true,
            feedback: true,
            entries: { select: { author: true, text: true } },
          },
        }),
      ).toEqual({
        status: 'BACKLOG',
        feedback: [],
        entries: [{ author: 'Retours', text: 'Le joueur a supprimé son retour.' }],
      });
    } finally {
      await db.boardTask.delete({ where: { id: task.id } });
    }
  });
});
