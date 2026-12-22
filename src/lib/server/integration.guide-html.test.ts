import 'dotenv/config';
import { describe, expect, it } from 'vitest';
import { resolveIdentity } from './accounts';
import { db } from './db';
import { guideHtml } from './guide-html';
import { deleteGuide, editGuide } from './guides';
import { renderGuide } from './markdown';
import { PREFIX, identity, setupIntegration } from './test-helpers';

setupIntegration();

async function guide(contentMd: string) {
  const created = await resolveIdentity(identity(), null);
  if (!created.ok) throw new Error('compte non créé');
  const id = `${PREFIX}-${Math.random()}`;
  const game = await db.game.create({
    data: { platform: 'STEAM', platformGameId: id, slug: id, name: `${PREFIX} rendu` },
  });
  return db.guide.create({
    data: { gameId: game.id, authorId: created.userId, title: 'Guide', contentMd },
  });
}

const copies = (guideId: string) => db.guideHtml.count({ where: { guideId } });

describe('rendu enregistré des guides', () => {
  it('met en forme un texte une seule fois, et sert ensuite la copie', async () => {
    const { id } = await guide('## Un');
    expect(await guideHtml(id, ['## Un', '## Un', '- [ ] Deux'])).toEqual([
      renderGuide('## Un'),
      renderGuide('## Un'),
      renderGuide('- [ ] Deux'),
    ]);
    expect(await copies(id)).toBe(2);

    await db.guideHtml.updateMany({ where: { guideId: id }, data: { html: 'copie' } });
    expect(await guideHtml(id, ['## Un'])).toEqual(['copie']);
    expect(await guideHtml(id, ['## Un **corrigé**'])).toEqual([renderGuide('## Un **corrigé**')]);
  });

  it('supporte deux visites simultanées d’un guide jamais rendu', async () => {
    const { id } = await guide('## Un');
    const [first, second] = await Promise.all([guideHtml(id, ['## Un']), guideHtml(id, ['## Un'])]);
    expect(first).toEqual(second);
    expect(await copies(id)).toBe(1);
  });

  it('ne garde rien d’un texte modifié ou supprimé, mais survit à un vote', async () => {
    const { id, authorId } = await guide('## Avant');
    await guideHtml(id, ['## Avant']);
    await db.guide.update({ where: { id }, data: { score: 3 } });
    expect(await copies(id)).toBe(1);
    await editGuide(id, { id: authorId, role: 'USER' }, { contentMd: '## Après' });
    expect(await copies(id)).toBe(0);
    await guideHtml(id, ['## Après']);
    await deleteGuide(id, authorId);
    expect(await copies(id)).toBe(0);
  });
});
