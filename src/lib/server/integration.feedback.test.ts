// Tests sur un vrai PostgreSQL : `npm run dev:db` ou le service de la CI.
import 'dotenv/config';
import { describe, expect, it } from 'vitest';
import { resolveIdentity } from './accounts';
import { db } from './db';
import { myFeedback, setFeedbackStatus } from './feedback';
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
